import path from 'node:path';
import { printRaw } from '@unified-latex/unified-latex-util-print-raw';
import { parseLatexAst, escapePercentInUrlMacros, protectVerbatimContent } from '../parser/latexParser.js';
import type {
  AssetRequest,
  ConversionContext,
  ConvertedPage,
  LatexProject,
  PagePlan,
  ProfileDefinition,
} from '../types.js';
import { bookBase } from '@eb/book-core';
import type { BookPageFrontmatter, DiagnosticItem } from '@eb/book-core';
import {
  groupSideBySideMinipages,
  handleGenericEnvironment,
  handleGenericGroup,
  handleGenericMacro,
  renderGenericPrimitive,
} from './genericLatex.js';
import {
  handleElegantBookEnvironment,
  handleElegantBookMacro,
} from './elegantBook.js';
import { resolveSourceAssetFile } from '../assets/assetConverter.js';
import { normalizeMdxOutput, sanitizeMathLatex, sha256Hex } from './utils.js';

const WEBP_CONVERTIBLE_EXTS = new Set(['.pdf', '.png', '.jpg', '.jpeg']);

/**
 * Resolve a LaTeX \includegraphics path into a public asset URL + relative asset output path.
 * PDF figures and raster images (.png/.jpg/.jpeg) are mapped to `.webp` for fast web delivery.
 */
export function resolveAssetOutputPath(
  rawPath: string,
  bookId: string,
  srcDir?: string,
): { publicUrl: string; outRelPath: string } {
  const cleaned = rawPath.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  const ext = path.posix.extname(cleaned).toLowerCase();
  let outRelPath: string;
  if (WEBP_CONVERTIBLE_EXTS.has(ext)) {
    outRelPath = cleaned.slice(0, -ext.length) + '.webp';
  } else if (ext === '') {
    const resolvedSrc = srcDir ? resolveSourceAssetFile(srcDir, cleaned) : null;
    const diskExt = resolvedSrc ? path.extname(resolvedSrc).toLowerCase() : '.pdf';
    outRelPath = WEBP_CONVERTIBLE_EXTS.has(diskExt) ? cleaned + '.webp' : cleaned + diskExt;
  } else {
    outRelPath = cleaned;
  }
  const publicUrl = `${bookBase(bookId)}assets/${outRelPath}`;
  return { publicUrl, outRelPath };
}

/**
 * Serialize BookPageFrontmatter into clean YAML frontmatter block.
 */
export function serializeFrontmatterYaml(fm: BookPageFrontmatter): string {
  const lines: string[] = ['---'];
  const emitStr = (k: string, v: string | undefined) => {
    if (v === undefined) return;
    lines.push(`${k}: ${JSON.stringify(v)}`);
  };
  const emitNum = (k: string, v: number | undefined) => {
    if (v === undefined) return;
    lines.push(`${k}: ${v}`);
  };

  emitStr('title', fm.title);
  emitStr('description', fm.description);
  emitStr('book', fm.book);
  emitStr('role', fm.role);
  emitNum('part', fm.part);
  emitNum('chapter', fm.chapter);
  emitStr('section', fm.section);
  emitNum('order', fm.order);
  emitStr('label', fm.label);
  if (fm.rawLabels && fm.rawLabels.length > 0) {
    lines.push('rawLabels:');
    for (const lbl of fm.rawLabels) {
      lines.push(`  - ${JSON.stringify(lbl)}`);
    }
  }
  lines.push('---');
  return lines.join('\n');
}

/**
 * Run the 3-layer AST → MDX conversion pipeline on a single LaTeX page source.
 */
export function convertLatexPageToMdx(params: {
  source: string;
  plan: PagePlan;
  project: LatexProject;
  profile: ProfileDefinition;
  bookId: string;
  assetsMap: Map<string, AssetRequest>;
  extraIndexSpecs?: string[];
}): ConvertedPage {
  const { source, plan, project, profile, bookId, assetsMap, extraIndexSpecs } = params;
  const { source: protectedSource, verbatimBlocks, verbatimInlines } = protectVerbatimContent(
    source.replace(/\r\n/g, '\n').replace(/\r/g, '\n'),
  );
  const normalizedSource = escapePercentInUrlMacros(protectedSource);
  const ast = parseLatexAst(normalizedSource, project.macros);

  const diagnostics: DiagnosticItem[] = [];
  const footnotes: Array<{ id: string; content: string }> = [];
  const pendingFootnoteIds: string[] = [];
  let footnoteSeq = 0;

  const sourceBlocks: ConvertedPage['sourceBlocks'] = [];
  const ctx: ConversionContext = {
    bookId,
    project,
    page: plan,
    profile,
    source: normalizedSource,
    diagnostics,
    sourceBlocks,
    assets: assetsMap,
    footnotes,
    inMath: false,
    listDepth: 0,
    verbatimBlocks,
    verbatimInlines,
    suppressFirstHeading:
      plan.role === 'chapter' ||
      plan.role === 'section' ||
      plan.role === 'frontmatter' ||
      plan.role === 'backmatter',

    registerAsset(rawPath: string, line?: number): string {
      const key = rawPath.trim().replace(/\\/g, '/');
      const existing = assetsMap.get(key);
      if (existing) return existing.publicUrl;
      const { publicUrl, outRelPath } = resolveAssetOutputPath(key, bookId, project.rootDir);
      assetsMap.set(key, {
        rawPath: key,
        publicUrl,
        outRelPath,
        sourceLoc: line ? { file: plan.sourceFile, line } : { file: plan.sourceFile, line: 1 },
      });
      return publicUrl;
    },

    addDiagnostic(code, severity, message, opts) {
      const excerpt = opts?.excerpt;
      diagnostics.push({
        code,
        severity,
        message,
        pageId: plan.pageId,
        sourceLoc: { file: plan.sourceFile, line: opts?.line ?? 1 },
        excerpt,
        excerptSha256: excerpt ? sha256Hex(excerpt) : undefined,
      });
    },

    addFootnote(content: string): string {
      footnoteSeq += 1;
      const id = String(footnoteSeq);
      footnotes.push({ id, content });
      return id;
    },

    reserveFootnoteMark(): string {
      footnoteSeq += 1;
      const id = String(footnoteSeq);
      pendingFootnoteIds.push(id);
      return id;
    },

    resolveFootnoteText(content: string): string {
      const id = pendingFootnoteIds.shift() ?? String(++footnoteSeq);
      footnotes.push({ id, content });
      return id;
    },

    renderMathNodes(nodes: any[]): string {
      return sanitizeMathLatex(printRaw(nodes), project.macros);
    },

    renderMathString(latex: string): string {
      return sanitizeMathLatex(latex, project.macros);
    },

    renderNode(node: any, opts?: { inline?: boolean }): string {
      if (!node) return '';

      // Profiles recognize their own synthetic nodes and return null otherwise.
      if (profile.handleGroup) {
        const res = profile.handleGroup(node, ctx);
        if (res !== null) return res;
      }

      // Generic grouped side-by-side minipages
      if (node.type === 'eb_minipage_row' && Array.isArray(node.items)) {
        const cols = node.items.length;
        const inner = node.items
          .map((item: any) => ctx.renderNode(item).trim())
          .filter(Boolean)
          .join('\n\n');
        return `\n\n<div className="eb-minipage-row" data-cols="${cols}">\n\n${inner}\n\n</div>\n\n`;
      }

      if (node.type === 'environment') {
        // Layer 3 -> Layer 2 -> Layer 1 -> Graceful Fallback
        const l3 = profile.handleEnvironment?.(node, ctx);
        if (l3 !== null && l3 !== undefined) return l3;

        const l2 = handleElegantBookEnvironment(node, ctx);
        if (l2 !== null) return l2;

        const l1 = handleGenericEnvironment(node, ctx);
        if (l1 !== null) return l1;

        // Graceful fallback: never silently drop content!
        const raw = printRaw(node);
        ctx.addDiagnostic(
          'UNKNOWN_ENVIRONMENT',
          'warning',
          `Unrecognized LaTeX environment "\\begin{${node.env}}"; rendered inner content with fallback.`,
          { line: node.position?.start?.line, excerpt: raw.slice(0, 200) },
        );
        const fallbackBody = ctx.renderNodes(node.content ?? [], { trim: true });
        return `\n\n<div data-latex-env="${node.env}">\n\n${fallbackBody}\n\n</div>\n\n`;
      }

      if (node.type === 'macro') {
        const l3 = profile.handleMacro?.(node, ctx);
        if (l3 !== null && l3 !== undefined) return l3;

        const l2 = handleElegantBookMacro(node, ctx);
        if (l2 !== null) return l2;

        const l1 = handleGenericMacro(node, ctx);
        if (l1 !== null) return l1;

        // Graceful fallback: render arguments if any, emit diagnostic
        const raw = printRaw(node);
        ctx.addDiagnostic(
          'UNKNOWN_MACRO',
          'info',
          `Unrecognized LaTeX macro "\\${node.content}"; preserved argument text.`,
          { line: node.position?.start?.line, excerpt: raw.slice(0, 160) },
        );
        if (Array.isArray(node.args) && node.args.length > 0) {
          return node.args
            .filter((a: any) => a.openMark === '{')
            .map((a: any) => ctx.renderNodes(a.content ?? [], { inline: true }))
            .join('');
        }
        return '';
      }

      if (node.type === 'group') {
        const l3 = profile.handleGroup?.(node, ctx);
        if (l3 !== null && l3 !== undefined) return l3;
        return handleGenericGroup(node, ctx);
      }

      return renderGenericPrimitive(node, ctx);
    },

    renderNodes(nodes: any[], opts?: { inline?: boolean; trim?: boolean }): string {
      if (!Array.isArray(nodes) || nodes.length === 0) return '';
      let seq = !opts?.inline && profile.transformBlockSequence
        ? profile.transformBlockSequence(nodes, ctx)
        : nodes;
      if (!opts?.inline) {
        seq = groupSideBySideMinipages(seq);
      }

      let out = '';
      for (let i = 0; i < seq.length; i++) {
        const n = seq[i];
        // Suppress LaTeX wrap-newline whitespace between two CJK characters
        if (n.type === 'whitespace' && out.length > 0) {
          const prevChar = out[out.length - 1];
          const nextNode = seq[i + 1];
          const nextFirst =
            nextNode?.type === 'string' && typeof nextNode.content === 'string'
              ? nextNode.content[0]
              : '';
          if (
            /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(prevChar) &&
            /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(nextFirst)
          ) {
            continue;
          }
        }
        const chunk = ctx.renderNode(n, opts);
        if (!chunk) continue;

        // Prevent two adjacent inline math spans `$a$` + `$b$` from merging into `$$`!
        if (out.endsWith('$') && !out.endsWith('$$') && chunk.startsWith('$') && !chunk.startsWith('$$')) {
          out += ' ';
        }
        out += chunk;
      }

      if (opts?.inline) {
        out = out.replace(/\n+/g, ' ').replace(/\s{2,}/g, ' ');
      }
      return opts?.trim ? out.trim() : out;
    },
  };

  let body = ctx.renderNodes(ast.content, { trim: true });

  // Append master-level extra index entries (e.g. |see{...}) if requested on this page
  if (extraIndexSpecs && extraIndexSpecs.length > 0) {
    const extraAst = parseLatexAst(
      extraIndexSpecs.map((s) => `\\index{${s}}`).join('\n'),
      project.macros,
    );
    const extraMdx = ctx.renderNodes(extraAst.content, { trim: true });
    if (extraMdx) {
      body = `${body}\n\n${extraMdx}`;
    }
  }

  // Append native MDX footnotes collected on this page
  if (footnotes.length > 0) {
    footnotes.sort((a, b) => Number(a.id) - Number(b.id));
    const fnItems = footnotes
      .map((fn) => `<FootnoteItem id="${fn.id}">\n\n${fn.content}\n\n</FootnoteItem>`)
      .join('\n\n');
    body = `${body}\n\n<FootnoteList>\n\n${fnItems}\n\n</FootnoteList>`;
  }

  body = normalizeMdxOutput(body);

  // Clean title by expanding custom macros inside any math expressions in frontmatter title
  const cleanedTitle = plan.title.replace(
    /\$([^$]+)\$/g,
    (_m, math) => `$${sanitizeMathLatex(math, project.macros)}$`,
  );

  const frontmatter: BookPageFrontmatter = {
    title: cleanedTitle,
    description: plan.description,
    role: plan.role,
    chapter: plan.chapter,
    section: plan.section,
    order: plan.order,
    label: plan.label,
    rawLabels: plan.rawLabels.filter(label => label !== plan.label),
  };

  const fullMdx = `${serializeFrontmatterYaml(frontmatter)}\n\n${body}`;

  return {
    plan,
    frontmatter,
    body,
    fullMdx,
    diagnostics,
    sourceBlocks,
  };
}
