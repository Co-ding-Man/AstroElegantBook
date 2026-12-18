#!/usr/bin/env node
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { importLatexBook } from './emitter/mdxEmitter.js';
import { verifyBookParity } from './verify/parityVerifier.js';

function printUsage(): void {
  console.log(`Usage:
  tsx packages/latex-importer/src/cli.ts import \\
    --profile <module-path|generic> \\
    --src <latex-project-dir> \\
    --out <book-output-dir> \\
    [--assets <public-assets-dir>] \\
    [--book-id <book-id>] \\
    [--master <master.tex>] \\
    [--chapters <1,2,3>] \\
    [--overrides <overrides.yaml>] \\
    [--no-assets]

  tsx packages/latex-importer/src/cli.ts verify \\
    --src <latex-project-dir> \\
    --book-dir <book-output-dir> \\
    --dist <astro-dist-dir> \\
    [--book-id <book-id>] \\
    [--aux <path/to/book.aux>] \\
    [--min-recall <0.99>] \\
    [--verbose]
`);
}

async function runImport(args: string[]): Promise<void> {
  let profile = 'generic';
  let srcDir = '';
  let outDir = '';
  let assetsDir: string | undefined;
  let bookId: string | undefined;
  let masterFile: string | undefined;
  let chapters: number[] | undefined;
  let overridesFile: string | undefined;
  let copyAssets = true;

  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    const next = () => {
      i += 1;
      if (i >= args.length) throw new Error(`Missing value for flag ${flag}`);
      return args[i];
    };

    switch (flag) {
      case '--profile':
        profile = next();
        break;
      case '--src':
        srcDir = next();
        break;
      case '--out':
        outDir = next();
        break;
      case '--assets':
        assetsDir = next();
        break;
      case '--book-id':
        bookId = next();
        break;
      case '--master':
        masterFile = next();
        break;
      case '--chapters':
        chapters = next()
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isFinite(n));
        break;
      case '--overrides':
        overridesFile = next();
        break;
      case '--no-assets':
        copyAssets = false;
        break;
      default:
        throw new Error(`Unknown option: ${flag}`);
    }
  }

  if (!srcDir || !outDir) {
    console.error('Error: --src and --out are required.');
    printUsage();
    process.exit(1);
  }

  const startMs = Date.now();
  const report = importLatexBook({
    profile: profile === 'generic' ? profile : (await import(pathToFileURL(resolve(profile)).href)).default,
    srcDir,
    outDir,
    assetsDir,
    bookId,
    masterFile,
    chapters,
    overridesFile,
    copyAssets,
  });
  const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(2);

  const totalRefs = report.bundle?.xref.refs.length ?? 0;
  const resolvedRefs = report.bundle?.xref.refs.filter((r) => Boolean(r.resolved)).length ?? 0;
  const unresolvedRefs = totalRefs - resolvedRefs;

  console.log(`\n[@eb/latex-importer] Import completed in ${elapsedSec}s`);
  console.log(`  Book ID:      ${report.bookId} (profile: ${report.profile})`);
  console.log(`  Output:       ${report.outDir}`);
  console.log(`  Pages:        ${report.pagesEmitted} MDX files parsed & validated by @eb/book-core`);
  console.log(
    `  XRefs:        ${report.bundle?.xref.all.length ?? 0} targets, ${resolvedRefs}/${totalRefs} refs resolved (${unresolvedRefs} unresolved)`,
  );
  console.log(
    `  Indices:      ${report.bundle?.indices.main.length ?? 0} main entries, ${report.bundle?.indices.symbol.length ?? 0} symbol entries`,
  );
  if (copyAssets && assetsDir) {
    console.log(
      `  Assets:       ${report.assets.requested} referenced (${report.assets.copied} copied, ${report.assets.convertedPdf} PDF→PNG, ${report.assets.skippedUpToDate} cached, ${report.assets.missing.length} missing)`,
    );
  }
  console.log(
    `  Diagnostics:  ${report.importerDiagnostics.length} importer, ${report.bookCoreDiagnostics.length} book-core (saved to diagnostics.json)\n`,
  );
}

function runVerify(args: string[]): void {
  let srcDir = '';
  let bookDir = '';
  let distDir = 'dist';
  let bookId: string | undefined;
  let auxFile: string | undefined;
  let minCjkRecall = 0.985;
  let verbose = false;

  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    const next = () => {
      i += 1;
      if (i >= args.length) throw new Error(`Missing value for flag ${flag}`);
      return args[i];
    };

    switch (flag) {
      case '--src':
        srcDir = next();
        break;
      case '--book-dir':
        bookDir = next();
        break;
      case '--dist':
        distDir = next();
        break;
      case '--book-id':
        bookId = next();
        break;
      case '--aux':
        auxFile = next();
        break;
      case '--min-recall':
        minCjkRecall = Number(next());
        break;
      case '--verbose':
        verbose = true;
        break;
      default:
        throw new Error(`Unknown option: ${flag}`);
    }
  }

  if (!srcDir || !bookDir) {
    console.error('Error: --src and --book-dir are required.');
    printUsage();
    process.exit(1);
  }

  const startMs = Date.now();
  const report = verifyBookParity({
    srcDir,
    bookDir,
    distDir,
    bookId,
    auxFile,
    minCjkRecall,
    verbose,
  });
  const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(2);

  console.log(`\n[@eb/latex-importer] Parity verification completed in ${elapsedSec}s (${report.bookId})`);
  console.log(
    `  1. Lock:      hasLock=${report.lockStatus.hasLock} | staleSources=${report.lockStatus.staleSources.length} | tamperedMdx=${report.lockStatus.tamperedMdx.length}`,
  );
  console.log(
    `  2. CJK Text:  ${report.cjkSummary.totalMatchedChars}/${report.cjkSummary.totalSourceChars} chars matched (recall ${(report.cjkSummary.overallRecall * 100).toFixed(3)}%) | html=${report.cjkSummary.totalHtmlChars}`,
  );
  console.log(
    `  3. Math:      source=${report.mathSummary.totalSourceMath} | html(KaTeX)=${report.mathSummary.totalHtmlMath} | katexErrors=${report.mathSummary.katexErrors} | pagesWithDrop=${report.mathSummary.pagesWithMathDrop}`,
  );
  console.log(
    `  4. Structure: refs=${report.structureSummary.totalHtmlRefs}/${report.structureSummary.totalSourceRefs} (missing=${report.structureSummary.missingRefs}) | footnotes=${report.structureSummary.totalHtmlFootnotes}/${report.structureSummary.totalSourceFootnotes} | commentboxes=${report.structureSummary.totalHtmlCommentboxes}/${report.structureSummary.totalSourceCommentboxes}`,
  );
  console.log(
    `                brokenRoutes=${report.structureSummary.brokenRoutes} | brokenAnchors=${report.structureSummary.brokenAnchors} | missingImages=${report.structureSummary.missingImages}`,
  );
  if (report.auxSummary) {
    console.log(
      `  5. .aux GT:   ${report.auxSummary.matched}/${report.auxSummary.totalAuxLabels} exact matches (${report.auxSummary.mismatched.length} mismatches)`,
    );
  }

  const problemPages = report.pageDetails.filter((p) => p.issues.length > 0);
  if (problemPages.length > 0) {
    console.log(`\n  Pages with parity findings (${problemPages.length}/${report.pagesChecked}):`);
    for (const p of problemPages.slice(0, verbose ? 100 : 20)) {
      console.log(`    - ${p.pageId} (${p.sourceFile}):`);
      for (const issue of p.issues) {
        console.log(`        * ${issue}`);
      }
    }
  }

  if (verbose) {
    const anyMissing = report.pageDetails.filter((p) => p.missingCjkSnippets.length > 0);
    if (anyMissing.length > 0) {
      console.log(`\n  Detailed missing CJK snippets (>=3 chars) across ${anyMissing.length} pages:`);
      for (const p of anyMissing) {
        console.log(
          `    - ${p.pageId} (${(p.cjkRecall * 100).toFixed(2)}%): ${p.missingCjkSnippets
            .map((s) => `"${s.slice(0, 30)}"`)
            .join(' | ')}`,
        );
      }
    }
  }

  console.log(`\n  Result: ${report.passed ? 'PASS' : 'NEEDS ATTENTION'}\n`);
  if (!report.passed) {
    process.exit(1);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0];
  if (!command || command === '-h' || command === '--help') {
    printUsage();
    process.exit(0);
  }
  if (command === 'import') {
    await runImport(args.slice(1));
    return;
  }
  if (command === 'verify') {
    runVerify(args.slice(1));
    return;
  }
  console.error(`Unknown command: "${command}"`);
  printUsage();
  process.exit(1);
}

await main();
