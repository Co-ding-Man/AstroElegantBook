import fs from 'node:fs';
import path from 'node:path';
import {
  buildBookManifest,
  buildBookSemanticBundle,
  clearBookBundleCache,
  loadBookSemanticBundle,
  type BookPageInput,
  type BookSemanticBundle,
  type DiagnosticItem,
} from '@eb/book-core';
import { loadLatexProject } from '../loader/projectLoader.js';
import { genericProfile } from '../layers/profiles/generic.js';
import { convertLatexPageToMdx } from '../layers/pipeline.js';
import {
  applyOverridesForFile,
  assertAllOverridesApplied,
  loadOverridesFile,
} from '../diagnostics/overrides.js';
import { processBookAssets } from '../assets/assetConverter.js';
import { sha256Text, type ImportLockFile } from '../verify/parityVerifier.js';
import type {
  AssetConversionResult,
  AssetRequest,
  ConvertedPage,
  ImportOptions,
  ImportReport,
  OverrideRule,
} from '../types.js';

function resolveAssetsTargetDir(assetsDir: string): string {
  const resolved = path.resolve(assetsDir);
  if (path.basename(resolved).toLowerCase() === 'assets') {
    return resolved;
  }
  return path.join(resolved, 'assets');
}

/**
 * Execute the full 3-layer deterministic LaTeX → AstroElegantBook import pipeline.
 */
export function importLatexBook(options: ImportOptions): ImportReport {
  const profile = options.profile === 'generic' ? genericProfile : options.profile;
  if (!profile?.buildBookConfig) throw new Error('Expected an importer profile definition');
  const srcDir = path.resolve(options.srcDir);
  const outDir = path.resolve(options.outDir);
  const bookId = options.bookId ?? path.basename(outDir) ?? profile.defaultBookId;

  // 1. Load project structure, metadata, macros, and document order
  const project = loadLatexProject(srcDir, {
    masterFile: options.masterFile,
    chapters: options.chapters,
  });

  // 2. Load optional overrides.yaml
  const overrideRules: OverrideRule[] = options.overridesFile
    ? loadOverridesFile(options.overridesFile)
    : [];
  const matchedRuleIndices = new Set<number>();

  // 3. Convert every included .tex file through the 3-layer AST → MDX pipeline
  const assetsMap = new Map<string, AssetRequest>();
  const importerDiagnostics: DiagnosticItem[] = [];
  const convertedPages: ConvertedPage[] = [];

  for (let i = 0; i < project.pages.length; i++) {
    const plan = project.pages[i];
    let rawTex = plan.inlineSource ?? fs.readFileSync(plan.sourceAbsPath, 'utf8');

    // Phase A overrides: replace_latex
    if (overrideRules.length > 0) {
      rawTex = applyOverridesForFile({
        fileKey: plan.sourceFile,
        altFileKey: plan.pageId,
        content: rawTex,
        action: 'replace_latex',
        rules: overrideRules,
        matchedRuleIndices,
      });
    }

    // Attach master-level |see{...} index marks onto the last page
    const extraIndexSpecs =
      i === project.pages.length - 1 && project.masterIndexRaw.length > 0
        ? project.masterIndexRaw
        : undefined;

    const converted = convertLatexPageToMdx({
      source: rawTex,
      plan,
      project,
      profile,
      bookId,
      assetsMap,
      extraIndexSpecs,
    });

    // Phase B overrides: replace_mdx
    if (overrideRules.length > 0) {
      converted.fullMdx = applyOverridesForFile({
        fileKey: plan.sourceFile,
        altFileKey: plan.pageId,
        content: converted.fullMdx,
        action: 'replace_mdx',
        rules: overrideRules,
        matchedRuleIndices,
      });
    }

    importerDiagnostics.push(...converted.diagnostics);
    convertedPages.push(converted);
  }

  // Verify all configured overrides matched loudly
  if (overrideRules.length > 0) {
    assertAllOverridesApplied(overrideRules, matchedRuleIndices);
  }

  // 4. Emit book.config.json and all .mdx files
  fs.mkdirSync(outDir, { recursive: true });
  const bookConfig = profile.buildBookConfig(project, bookId);
  fs.writeFileSync(
    path.join(outDir, 'book.config.json'),
    JSON.stringify(bookConfig, null, 2) + '\n',
    'utf8',
  );

  const lockPages: ImportLockFile['pages'] = {};
  for (const page of convertedPages) {
    const outAbs = path.join(outDir, page.plan.outRelPath);
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    fs.writeFileSync(outAbs, page.fullMdx, 'utf8');
    const srcAbs = path.join(srcDir, page.plan.sourceFile);
    lockPages[page.plan.pageId] = {
      sourceFile: page.plan.sourceFile,
      outRelPath: page.plan.outRelPath,
      sourceSha256: fs.existsSync(srcAbs) ? sha256Text(fs.readFileSync(srcAbs, 'utf8')) : '',
      mdxSha256: sha256Text(page.fullMdx),
    };
  }

  const pages = Object.fromEntries(convertedPages.map(({plan, sourceBlocks}) => [
    plan.pageId, { file: plan.sourceFile, blocks: sourceBlocks },
  ]));
  fs.writeFileSync(path.join(outDir, 'source-map.json'),
    JSON.stringify({ version: 1, bookId, pages }, null, 2) + '\n', 'utf8');

  const masterAbs = path.join(srcDir, project.masterFile);
  const abbrAbs = path.join(srcDir, 'usual_abbr.tex');
  const lockFile: ImportLockFile = {
    version: 1,
    bookId,
    profile: profile.id,
    masterFile: project.masterFile,
    masterSha256: fs.existsSync(masterAbs) ? sha256Text(fs.readFileSync(masterAbs, 'utf8')) : '',
    usualAbbrSha256: fs.existsSync(abbrAbs) ? sha256Text(fs.readFileSync(abbrAbs, 'utf8')) : undefined,
    pages: lockPages,
  };
  fs.writeFileSync(
    path.join(outDir, 'import-lock.json'),
    JSON.stringify(lockFile, null, 2) + '\n',
    'utf8',
  );

  // 5. Process assets (copy jpg/png, convert pdf -> png via pdftoppm)
  let assetResult: AssetConversionResult = {
    requested: assetsMap.size,
    copied: 0,
    convertedPdf: 0,
    skippedUpToDate: 0,
    missing: [],
  };
  let resolvedAssetsDir: string | undefined;

  if (options.copyAssets !== false && options.assetsDir) {
    resolvedAssetsDir = resolveAssetsTargetDir(options.assetsDir);
    assetResult = processBookAssets({
      srcDir,
      assetsDir: resolvedAssetsDir,
      requests: Array.from(assetsMap.values()),
      diagnostics: importerDiagnostics,
    });
  }

  // 6. Validate 100% of generated MDX files with @eb/book-core!
  let bundle: BookSemanticBundle | undefined;
  let bookCoreDiagnostics: DiagnosticItem[] = [];

  if (options.validateWithBookCore !== false) {
    if (path.basename(outDir) === bookId) {
      clearBookBundleCache(bookId);
      bundle = loadBookSemanticBundle(path.dirname(outDir), bookId, {
        forceReload: true,
        mode: 'warn',
      });
    } else {
      const inputs: BookPageInput[] = convertedPages.map((p) => ({
        pageId: p.plan.pageId,
        frontmatter: p.frontmatter,
        body: p.body,
      }));
      const bodies: Record<string, string> = {};
      for (const p of convertedPages) bodies[p.plan.pageId] = p.body;
      const manifest = buildBookManifest(bookConfig, inputs);
      bundle = buildBookSemanticBundle(manifest, bodies, { mode: 'warn' });
    }
    bookCoreDiagnostics = bundle.diagnostics;
  }

  // 7. Emit diagnostics.json
  const diagnosticsPayload = {
    generatedAt: new Date().toISOString(),
    bookId,
    profile: profile.id,
    srcDir,
    pagesEmitted: convertedPages.length,
    assets: assetResult,
    summary: {
      importerWarnings: importerDiagnostics.filter((d) => d.severity === 'warning').length,
      importerErrors: importerDiagnostics.filter((d) => d.severity === 'error').length,
      importerInfos: importerDiagnostics.filter((d) => d.severity === 'info').length,
      bookCoreWarnings: bookCoreDiagnostics.filter((d) => d.severity === 'warning').length,
      bookCoreErrors: bookCoreDiagnostics.filter((d) => d.severity === 'error').length,
      totalXRefTargets: bundle?.xref.all.length ?? 0,
      totalRefs: bundle?.xref.refs.length ?? 0,
      resolvedRefs: bundle?.xref.refs.filter((r) => Boolean(r.resolved)).length ?? 0,
      unresolvedRefs: bundle?.xref.refs.filter((r) => !r.resolved).length ?? 0,
      mainIndexEntries: bundle?.indices.main.length ?? 0,
      symbolIndexEntries: bundle?.indices.symbol.length ?? 0,
    },
    importerDiagnostics,
    bookCoreDiagnostics,
  };

  fs.writeFileSync(
    path.join(outDir, 'diagnostics.json'),
    JSON.stringify(diagnosticsPayload, null, 2) + '\n',
    'utf8',
  );

  return {
    bookId,
    profile: profile.id,
    srcDir,
    outDir,
    assetsDir: resolvedAssetsDir,
    pagesEmitted: convertedPages.length,
    assets: assetResult,
    importerDiagnostics,
    bookCoreDiagnostics,
    bundle,
  };
}
