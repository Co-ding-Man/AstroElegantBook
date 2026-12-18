import fs from 'node:fs';
import path from 'node:path';
import { printRaw } from '@unified-latex/unified-latex-util-print-raw';
import { normalizeLabelId, toDomAnchor } from '@eb/book-core';
import { expandMacroNodeToLatex } from '../parser/latexParser.js';
import type { ConversionContext } from '../types.js';
import {
  escapeJsxAttr,
  escapeMdxProse,
  formatJsxAttrs,
  nodesToPlainText,
  resolveLatexAccent,
  sanitizeMathLatex,
} from './utils.js';
import {
  extractRawMathBody,
  extractLabelFromMathString,
  renderInlineMathNode,
  renderDisplayMathLatex,
  renderNumberedAlignEnv,
} from './mathEnvironments.js';

export { extractRawMathBody, renderInlineMathNode, renderDisplayMathLatex };

const FONT_SWITCH_MACROS = new Set([
  'bf',
  'bfseries',
  'it',
  'itshape',
  'citshape',
  'sl',
  'slshape',
  'em',
  'rm',
  'rmfamily',
  'sf',
  'sffamily',
  'tt',
  'ttfamily',
  'small',
  'footnotesize',
  'scriptsize',
  'tiny',
  'large',
  'Large',
  'LARGE',
  'huge',
  'Huge',
  'normalsize',
  'normalfont',
  'cnormal',
  'cfs',
  'color',
  'raggedright',
  'raggedleft',
  'centering',
  'hfill',
  'songti',
  'heiti',
  'kaishu',
  'fangsong',
]);

const IGNORED_NOOP_MACROS = new Set([
  'phantomsection',
  'addcontentsline',
  'addtocontents',
  'markboth',
  'newpage',
  'pagebreak',
  'clearpage',
  'cleardoublepage',
  'noindent',
  'centering',
  'raggedright',
  'raggedleft',
  'tcbbreak',
  'vspace',
  'setstretch',
  'setlength',
  'setcellgapes',
  'makegapedcells',
  'small',
  'normalsize',
  'large',
  'Large',
  'footnotesize',
  'scriptsize',
  'rmfamily',
  'sffamily',
  'normalfont',
  'citshape',
  'cnormal',
  'cfs',
  'hfill',
  'vfill',
  'allowbreak',
  'protect',
  'relax',
  'enlargethispage',
  'baselineskip',
  'linebreak',
  'renewcommand',
  'arraystretch',
  'adftripleflourishleft',
  'adftripleflourishright',
  'cprotect',
  'nocite',
  'appendix',
  'ebibname',
  'rule',
  'lipsum',
]);

const ACCENT_CMDS = new Set(["'", '`', '"', '^', '~', 'v', 'c', '=', 'u']);

/**
 * Helper to get the content array of a specific positional macro argument.
 */
export function getArgNodes(node: any, index: number): any[] {
  const arg = node?.args?.[index];
  if (!arg || !Array.isArray(arg.content)) return [];
  return arg.content;
}

/**
 * Helper to get the last mandatory `{...}` argument of a macro.
 */
export function getLastMandatoryArgNodes(node: any): any[] {
  if (!Array.isArray(node?.args)) return [];
  for (let i = node.args.length - 1; i >= 0; i--) {
    if (node.args[i]?.openMark === '{') {
      return node.args[i].content ?? [];
    }
  }
  return [];
}

/**
 * Render `itemize` or `enumerate` list into clean Markdown list syntax (supporting nesting & display math inside items).
 */
export function renderListEnv(
  node: any,
  ordered: boolean,
  ctx: ConversionContext,
): string {
  const items: Array<{ optLabel?: string; nodes: any[] }> = [];
  let current: { optLabel?: string; nodes: any[] } | null = null;

  for (const child of node.content ?? []) {
    if (child.type === 'macro' && child.content === 'item') {
      const optArg = child.args?.find((a: any) => a.openMark === '[');
      const optLabel = optArg?.content?.length ? ctx.renderNodes(optArg.content, { inline: true, trim: true }) : undefined;
      current = { optLabel, nodes: [] };
      items.push(current);
      continue;
    }
    if (current) {
      current.nodes.push(child);
    }
  }

  if (items.length === 0) return '';

  // Detect enumerate label style: (a)/(b)/(c), (i)/(ii)/(iii), or custom \item[...] labels
  const envOptArg = node.args?.find((a: any) => a.openMark === '[');
  const envOptRaw = envOptArg?.content ? printRaw(envOptArg.content) : '';
  const allHaveOptLabel = items.every((it) => Boolean(it.optLabel));
  const isSequentialAlpha =
    ordered &&
    ((/\\alph\*?/.test(envOptRaw) && !allHaveOptLabel) ||
      (allHaveOptLabel &&
        items.every((it, idx) => it.optLabel === `(${String.fromCharCode(97 + idx)})`)));
  const isSequentialRoman =
    ordered &&
    (/\\roman\*?/.test(envOptRaw) && !allHaveOptLabel);
  const isCustomMarkerList = ordered && allHaveOptLabel && !isSequentialAlpha && !isSequentialRoman;

  const prevDepth = ctx.listDepth;
  ctx.listDepth = prevDepth + 1;

  if (isSequentialAlpha || isSequentialRoman || isCustomMarkerList) {
    const cls = isSequentialAlpha
      ? 'eb-ol-alpha'
      : isSequentialRoman
        ? 'eb-ol-roman'
        : 'eb-ol-custom';
    const liBlocks: string[] = [];
    for (const item of items) {
      const body = ctx.renderNodes(item.nodes, { trim: true });
      const markerAttr =
        isCustomMarkerList && item.optLabel ? ` data-marker="${escapeJsxAttr(item.optLabel)}"` : '';
      liBlocks.push(`<li${markerAttr}>\n\n${body}\n\n</li>`);
    }
    ctx.listDepth = prevDepth;
    const htmlList = `<ol className="${cls}">\n\n${liBlocks.join('\n\n')}\n\n</ol>`;
    return prevDepth === 0 ? `\n\n${htmlList}\n\n` : `\n\n${htmlList}\n\n`;
  }

  const renderedItems: string[] = [];

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    const bullet = ordered ? `${idx + 1}. ` : '- ';
    const indent = ordered ? '   ' : '  ';

    let body = ctx.renderNodes(item.nodes, { trim: true });
    if (item.optLabel) {
      body = `**${item.optLabel}** ${body}`;
    }

    // Indent continuation lines cleanly (preserving blank lines)
    const lines = body.split('\n');
    const formatted = lines
      .map((l, lineIdx) => {
        if (lineIdx === 0) return bullet + l;
        if (l.trim() === '') return '';
        return indent + l;
      })
      .join('\n');
    renderedItems.push(formatted);
  }

  ctx.listDepth = prevDepth;
  const listStr = renderedItems.join('\n\n');
  return prevDepth === 0 ? `\n\n${listStr}\n\n` : `\n${listStr}\n`;
}

/**
 * Render `tabular` / `tabular*` into clean JSX HTML `<table>` (handles `\multirow`, `\multicolumn`, `\makecell`, math & images inside cells).
 */
function sanitizeJsxTableCell(cellHtml: string): string {
  // Inside JSX <td>/<th>, Markdown backticks are not parsed as inline code and raw `{`/`}` break MDX expressions
  return cellHtml.replace(/``\s*([\s\S]+?)\s*``|`([^`]+)`/g, (_m, dbl, sgl) => {
    const raw = String(dbl ?? sgl ?? '');
    const esc = raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\{/g, '&#123;')
      .replace(/\}/g, '&#125;');
    return `<code>${esc}</code>`;
  });
}

export function renderTabularEnv(node: any, ctx: ConversionContext): string {
  // Split content nodes by top-level \\ (macro `\\`) and `&` (string `&`)
  const rows: any[][][] = [];
  let curRow: any[][] = [];
  let curCell: any[] = [];

  const flushCell = () => {
    curRow.push(curCell);
    curCell = [];
  };
  const flushRow = () => {
    flushCell();
    // Skip empty/hline-only trailing rows
    const hasContent = curRow.some((cell) =>
      cell.some(
        (n) =>
          n.type !== 'whitespace' &&
          n.type !== 'comment' &&
          !(n.type === 'macro' && (n.content === 'hline' || n.content === 'toprule' || n.content === 'midrule' || n.content === 'bottomrule' || n.content === 'cline')),
      ),
    );
    if (hasContent) rows.push(curRow);
    curRow = [];
  };

  for (const child of node.content ?? []) {
    if (child.type === 'macro' && child.content === '\\') {
      flushRow();
      continue;
    }
    if (child.type === 'macro' && (child.content === 'hline' || child.content === 'toprule' || child.content === 'midrule' || child.content === 'bottomrule')) {
      continue;
    }
    if (child.type === 'string' && child.content === '&') {
      flushCell();
      continue;
    }
    curCell.push(child);
  }
  if (curCell.length > 0 || curRow.length > 0) {
    flushRow();
  }

  if (rows.length === 0) return '';

  // Track active rowSpans so placeholder `~` cells under a \multirow are skipped cleanly
  const activeRowSpans: number[] = [];
  const htmlRows: string[] = [];

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const cells = rows[rIdx];
    const htmlCells: string[] = [];

    for (let cIdx = 0; cIdx < cells.length; cIdx++) {
      if ((activeRowSpans[cIdx] ?? 0) > 0) {
        activeRowSpans[cIdx] -= 1;
        // Skip spanned placeholder cell if empty or `~`
        const rawText = nodesToPlainText(cells[cIdx]);
        if (!rawText || rawText === '~') continue;
      }

      const cellNodes = cells[cIdx].filter((n) => n.type !== 'comment');
      // Check for \multirow{n}{width}{content}
      const multirowNode = cellNodes.find(
        (n) => n.type === 'macro' && n.content === 'multirow',
      );
      if (multirowNode) {
        const spanNum = Number(nodesToPlainText(getArgNodes(multirowNode, 0))) || 1;
        if (spanNum > 1) activeRowSpans[cIdx] = spanNum - 1;
        const inner = sanitizeJsxTableCell(
          ctx.renderNodes(getArgNodes(multirowNode, 2), { inline: true, trim: true }),
        );
        htmlCells.push(`<td rowSpan={${spanNum}}>${inner}</td>`);
        continue;
      }

      // Check for \multicolumn{n}{align}{content}
      const multicolNode = cellNodes.find(
        (n) => n.type === 'macro' && n.content === 'multicolumn',
      );
      if (multicolNode) {
        const spanNum = Number(nodesToPlainText(getArgNodes(multicolNode, 0))) || 1;
        const inner = sanitizeJsxTableCell(
          ctx.renderNodes(getArgNodes(multicolNode, 2), { inline: true, trim: true }),
        );
        htmlCells.push(`<td colSpan={${spanNum}}>${inner}</td>`);
        continue;
      }

      const rendered = sanitizeJsxTableCell(ctx.renderNodes(cellNodes, { inline: true, trim: true }));
      const tag = rIdx === 0 && rows.length > 1 && isLikelyHeaderRow(cells) ? 'th' : 'td';
      htmlCells.push(`<${tag}>${rendered}</${tag}>`);
    }

    htmlRows.push(`<tr>${htmlCells.join('')}</tr>`);
  }

  return `\n\n<table className="eb-table">\n<tbody>\n${htmlRows.join('\n')}\n</tbody>\n</table>\n\n`;
}

function isLikelyHeaderRow(cells: any[][]): boolean {
  return cells.every((cell) =>
    cell.some(
      (n) =>
        (n.type === 'macro' && (n.content === 'textbf' || n.content === 'bf')) ||
        (n.type === 'group' && n.content?.some((c: any) => c.type === 'macro' && (c.content === 'bf' || c.content === 'bfseries'))),
    ),
  );
}

/**
 * Layer 1: Handle standard LaTeX environments.
 */
export function handleGenericEnvironment(node: any, ctx: ConversionContext): string | null {
  const env: string = node.env;
  const line = node.position?.start?.line;

  if (env === 'equation*') {
    return renderDisplayMathLatex(printRaw(node.content ?? []), ctx, { numbered: false, line });
  }
  if (env === 'equation') {
    const raw = printRaw(node.content ?? []);
    const lbl = extractLabelFromMathString(raw);
    return renderDisplayMathLatex(raw, ctx, {
      numbered: true,
      id: lbl ? normalizeLabelId(lbl) : undefined,
      rawLabel: lbl && lbl !== normalizeLabelId(lbl) ? lbl : undefined,
      line,
    });
  }
  if (env === 'align*' || env === 'gather*' || env === 'multline*') {
    const raw = printRaw(node.content ?? []);
    const wrapper = env === 'gather*' ? 'gathered' : 'aligned';
    return renderDisplayMathLatex(`\\begin{${wrapper}}\n${raw}\n\\end{${wrapper}}`, ctx, {
      numbered: false,
      line,
    });
  }
  if (env === 'align') {
    return renderNumberedAlignEnv(node, ctx);
  }
  if (env === 'itemize') {
    return renderListEnv(node, false, ctx);
  }
  if (env === 'enumerate') {
    return renderListEnv(node, true, ctx);
  }
  if (env === 'tabular' || env === 'tabular*') {
    return renderTabularEnv(node, ctx);
  }
  if (env === 'table' || env === 'table*') {
    const rawLabel = extractFirstLabel(node.content ?? []);
    const captionText = extractFirstCaptionPlainText(node.content ?? []);
    const inner = ctx.renderNodes(node.content ?? [], { trim: true });
    if (rawLabel) {
      const attrs = formatJsxAttrs({
        id: toDomAnchor(rawLabel),
        'data-raw-label': rawLabel,
        'data-caption': captionText || undefined,
        className: 'eb-table-wrap',
      });
      return `\n\n<div${attrs}>\n\n${inner}\n\n</div>\n\n`;
    }
    return `\n\n<div className="eb-table-wrap">\n\n${inner}\n\n</div>\n\n`;
  }
  if (env === 'center') {
    const inner = ctx.renderNodes(node.content ?? [], { trim: true });
    return `\n\n<div className="eb-center">\n\n${inner}\n\n</div>\n\n`;
  }
  if (env === 'flushright') {
    const inner = ctx.renderNodes(node.content ?? [], { trim: true });
    return `\n\n<div className="eb-align-right">\n\n${inner}\n\n</div>\n\n`;
  }
  if (env === 'flushleft') {
    const inner = ctx.renderNodes(node.content ?? [], { trim: true });
    return `\n\n<div className="eb-align-left">\n\n${inner}\n\n</div>\n\n`;
  }
  if (env === 'minipage') {
    const inner = ctx.renderNodes(node.content ?? [], { trim: true });
    return `\n\n<div className="eb-minipage">\n\n${inner}\n\n</div>\n\n`;
  }
  if (env === 'figure' || env === 'figure*') {
    return renderGenericFigureEnv(node, ctx);
  }
  if (env === 'quote' || env === 'quotation') {
    const inner = ctx.renderNodes(node.content ?? [], { trim: true });
    const quoted = inner
      .split('\n')
      .map((l) => `> ${l}`)
      .join('\n');
    return `\n\n${quoted}\n\n`;
  }

  return null;
}

/**
 * Extract numeric fraction from a `minipage` width argument (e.g. `0.4\textwidth` -> `0.4`, `\textwidth` -> `1`).
 */
export function parseMinipageWidthFraction(node: any): number | null {
  if (!node || node.type !== 'environment' || node.env !== 'minipage') return null;
  const widthArg = node.args?.[1]?.content ?? node.args?.[0]?.content ?? [];
  const raw = printRaw(widthArg).trim();
  const m = raw.match(/(\d+(?:\.\d+)?)\s*\\(?:textwidth|linewidth|columnwidth)/);
  if (m) return Number.parseFloat(m[1]);
  if (/^\\(?:textwidth|linewidth|columnwidth)$/.test(raw)) return 1;
  return null;
}

/**
 * Group consecutive narrow `minipage` environments (width <= 0.55 and row sum <= 1.05)
 * separated only by whitespace, comments, or horizontal spacing macros into a side-by-side row.
 */
export function groupSideBySideMinipages(nodes: any[]): any[] {
  const isHorizontalGap = (n: any): boolean => {
    if (!n) return false;
    if (n.type === 'whitespace' || n.type === 'comment') return true;
    if (n.type === 'macro') {
      return n.content === 'hfill' || n.content === 'hspace' || n.content === 'quad' || n.content === 'qquad';
    }
    return false;
  };

  const out: any[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const first = nodes[i];
    const w0 = parseMinipageWidthFraction(first);
    if (w0 !== null && w0 > 0 && w0 <= 0.55) {
      const items: any[] = [first];
      let sum = w0;
      let cursor = i;

      while (true) {
        let j = cursor + 1;
        while (j < nodes.length && isHorizontalGap(nodes[j])) j += 1;
        const cand = nodes[j];
        const w = parseMinipageWidthFraction(cand);
        if (w !== null && w > 0 && w <= 0.55 && sum + w <= 1.05) {
          items.push(cand);
          sum += w;
          cursor = j;
        } else {
          break;
        }
      }

      if (items.length >= 2) {
        out.push({ type: 'eb_minipage_row', items, position: first.position });
        i = cursor;
        continue;
      }
    }
    out.push(first);
  }
  return out;
}

/**
 * Recursively find the first `\label{...}` macro inside an environment's content
 * (including labels nested inside `\caption{...\label{...}}`).
 */
function extractFirstLabel(nodes: any[]): string | undefined {
  for (const n of nodes) {
    if (!n) continue;
    if (n.type === 'macro' && n.content === 'label') {
      const lbl = nodesToPlainText(getLastMandatoryArgNodes(n)).trim();
      if (lbl) return lbl;
    }
    if (Array.isArray(n.args)) {
      for (const arg of n.args) {
        if (Array.isArray(arg?.content)) {
          const found = extractFirstLabel(arg.content);
          if (found) return found;
        }
      }
    }
    if (Array.isArray(n.content)) {
      const found = extractFirstLabel(n.content);
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * Recursively find the first `\caption{...}` / `\captionof{...}{...}` plain text (stripping nested `\label{...}`).
 */
function extractFirstCaptionPlainText(nodes: any[]): string | undefined {
  for (const n of nodes) {
    if (!n) continue;
    if (n.type === 'macro' && (n.content === 'caption' || n.content === 'captionof')) {
      const argNodes = getLastMandatoryArgNodes(n).filter(
        (child: any) => !(child?.type === 'macro' && child.content === 'label'),
      );
      const txt = nodesToPlainText(argNodes).trim();
      if (txt) return txt;
    }
    if (Array.isArray(n.content)) {
      const found = extractFirstCaptionPlainText(n.content);
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * Render a standard `figure` / `figure*` environment (extracting `\includegraphics`, `\caption*`, and `\label`).
 */
export function renderGenericFigureEnv(node: any, ctx: ConversionContext): string {
  const line = node.position?.start?.line;
  const rawLabel = extractFirstLabel(node.content ?? []);
  let imgSrc: string | undefined;
  let captionNodes: any[] | undefined;

  const walk = (nodes: any[]) => {
    for (const n of nodes) {
      if (n.type === 'macro' && n.content === 'includegraphics') {
        const rawPath = nodesToPlainText(getLastMandatoryArgNodes(n));
        if (rawPath) imgSrc = ctx.registerAsset(rawPath, n.position?.start?.line ?? line);
      } else if (n.type === 'macro' && (n.content === 'caption' || n.content === 'captionof')) {
        captionNodes = getLastMandatoryArgNodes(n);
      } else if (Array.isArray(n.content)) {
        walk(n.content);
      }
    }
  };
  walk(node.content ?? []);

  if (imgSrc) {
    const caption = captionNodes ? ctx.renderNodes(captionNodes, { inline: true, trim: true }) : '';
    const attrs = formatJsxAttrs({
      id: rawLabel ? normalizeLabelId(rawLabel) : undefined,
      rawLabel: rawLabel && rawLabel !== normalizeLabelId(rawLabel) ? rawLabel : undefined,
      src: imgSrc,
    });
    if (caption) {
      return `\n\n<WrapFigure${attrs}>\n<Fragment slot="caption">${caption}</Fragment>\n</WrapFigure>\n\n`;
    }
    return `\n\n<WrapFigure${attrs} />\n\n`;
  }

  const fallback = ctx.renderNodes(node.content ?? [], { trim: true });
  const attrs = formatJsxAttrs({
    id: rawLabel ? toDomAnchor(rawLabel) : undefined,
    'data-raw-label': rawLabel || undefined,
    className: 'eb-figure',
  });
  return `\n\n<figure${attrs}>\n\n${fallback}\n\n</figure>\n\n`;
}

/**
 * Layer 1: Handle `{...}` group nodes (including `{\bf ...}`, `{\it ...}`, `{\'e}`, etc.).
 */
export function handleGenericGroup(node: any, ctx: ConversionContext): string {
  const children: any[] = (node.content ?? []).filter((c: any) => c.type !== 'comment');
  if (children.length === 0) return '';

  // Skip leading whitespace inside group to inspect first directive
  let firstIdx = 0;
  while (firstIdx < children.length && children[firstIdx].type === 'whitespace') firstIdx++;
  const first = children[firstIdx];
  if (!first) return '';

  // Accent group like {\'e}, {\"a}, {\v s}, {\'c}
  if (first.type === 'macro' && ACCENT_CMDS.has(first.content)) {
    const restText = nodesToPlainText(children.slice(firstIdx + 1));
    if (restText.length > 0) {
      const resolved = resolveLatexAccent(first.content, restText[0]);
      if (resolved) {
        return resolved + escapeMdxProse(restText.slice(1));
      }
    }
  }

  // Font switch group: {\bf ...}, {\it ...}, {\citshape ...}, {\small ...}
  if (first.type === 'macro' && FONT_SWITCH_MACROS.has(first.content)) {
    const rest = children.slice(firstIdx + 1);
    const cmd = first.content;
    const inner = ctx.renderNodes(rest, { inline: true, trim: true });
    if (!inner) return '';

    if (cmd === 'bf' || cmd === 'bfseries') {
      return wrapInlineMarkdown('**', inner);
    }
    if (cmd === 'it' || cmd === 'itshape' || cmd === 'citshape' || cmd === 'sl' || cmd === 'em') {
      return wrapInlineMarkdown('*', inner);
    }
    if (cmd === 'tt' || cmd === 'ttfamily') {
      return `\`${inner}\``;
    }
    if (cmd === 'hfill') {
      return `<div className="eb-align-right">${inner}</div>`;
    }
    // Other style switches (\small, \color, \rm, etc.): render inner cleanly
    return inner;
  }

  return ctx.renderNodes(children, { inline: true });
}

/**
 * Safely wrap inline text in **...** or *...*, preserving leading/trailing whitespace outside markers.
 * Also handles JSX tags inside bold/italic by using <strong>/<em> when needed for MDX safety.
 */
function wrapInlineMarkdown(marker: '**' | '*', inner: string): string {
  const trimmed = inner.trim();
  if (!trimmed) return '';
  // If inner starts/ends with CJK punctuation, math `$`, or contains JSX tags, <strong>/<em> is rock-solid in CommonMark+MDX!
  const needsHtml =
    trimmed.includes('<') ||
    trimmed.includes('*') ||
    trimmed.startsWith('$') ||
    trimmed.endsWith('$') ||
    /^[`'"(\[（(「《【“‘]/.test(trimmed) ||
    /[`'")\].,;:!?）)」》】”’。，、；：！？]$/.test(trimmed);

  if (needsHtml) {
    const tag = marker === '**' ? 'strong' : 'em';
    return `<${tag}>${trimmed}</${tag}>`;
  }
  return `${marker}${trimmed}${marker}`;
}

/**
 * Layer 1: Handle standard LaTeX macros.
 */
export function handleGenericMacro(node: any, ctx: ConversionContext): string | null {
  const cmd: string = node.content;
  const line = node.position?.start?.line;

  // Ignored layout/formatting no-ops
  if (IGNORED_NOOP_MACROS.has(cmd)) {
    return '';
  }

  // Paragraph break
  if (cmd === 'par') {
    return '\n\n';
  }

  // Escaped characters & punctuation
  if (cmd === '%') return '%';
  if (cmd === '&') return '&amp;';
  if (cmd === '#') return '#';
  if (cmd === '$') return '\\$';
  if (cmd === '_') return '\\_';
  if (cmd === '{') return '&#123;';
  if (cmd === '}') return '&#125;';
  if (cmd === ' ') return ' ';
  if (cmd === ',' || cmd === ';' || cmd === ':' || cmd === '!') return '';
  if (cmd === '\\') return ctx.listDepth > 0 ? '\n' : '<br />\n';
  if (cmd === 'quad' || cmd === 'qquad' || cmd === 'enspace') return ' ';
  if (cmd === 'hspace') return '';
  if (cmd === 'LaTeX') return 'LaTeX';
  if (cmd === 'TeX') return 'TeX';
  if (cmd === 'CTeX') return 'CTeX';
  if (cmd === 'hologo') return nodesToPlainText(getLastMandatoryArgNodes(node));
  if (cmd === 'textbackslash') return '\\';
  if (cmd === 'ldots' || cmd === 'dots') return '…';

  // Protected verbatim blocks & inline code
  if (cmd === 'ebverbatimblock') {
    const idx = Number(nodesToPlainText(getLastMandatoryArgNodes(node)));
    const entry = ctx.verbatimBlocks?.[idx];
    if (!entry) return '';
    const fence = entry.code.includes('```') ? '````' : '```';
    return `\n\n${fence}${entry.lang}\n${entry.code}\n${fence}\n\n`;
  }
  if (cmd === 'ebverbatiminline') {
    const idx = Number(nodesToPlainText(getLastMandatoryArgNodes(node)));
    const code = ctx.verbatimInlines?.[idx] ?? '';
    if (code.includes('`')) return `\`\` ${code} \`\``;
    return `\`${code}\``;
  }

  // Official ElegantBook changelog & FAQ macros
  if (cmd === 'datechange') {
    const dateStr = ctx.renderNodes(getArgNodes(node, 0), { inline: true, trim: true });
    const descStr = ctx.renderNodes(getArgNodes(node, 1), { inline: true, trim: true });
    return `\n\n### ${dateStr}${descStr ? ` · ${descStr}` : ''}\n\n`;
  }
  if (cmd === 'question') {
    const q = ctx.renderNodes(getLastMandatoryArgNodes(node), { inline: true, trim: true });
    return q ? `**问：${q}** ` : '';
  }

  // Citations & BibTeX bibliography
  if (cmd === 'cite' || cmd === 'parencite') {
    const keys = nodesToPlainText(getLastMandatoryArgNodes(node));
    return keys ? `[${keys}]` : '';
  }
  if (cmd === 'printbibliography') {
    const bibPath = path.join(ctx.project.rootDir, 'reference.bib');
    if (!fs.existsSync(bibPath)) return '';
    const bibRaw = fs.readFileSync(bibPath, 'utf8');
    const entries: string[] = [];
    for (const m of bibRaw.matchAll(/@\w+\s*\{\s*([^,\s]+)\s*,([\s\S]*?)\n\}/g)) {
      const key = m[1].trim();
      const body = m[2];
      const field = (name: string) => {
        const fm = body.match(new RegExp(`\\b${name}\\s*=\\s*\\{`, 'i'));
        if (!fm || fm.index === undefined) return '';
        let p = fm.index + fm[0].length;
        let depth = 1;
        while (p < body.length && depth > 0) {
          if (body[p] === '\\') {
            p += 2;
            continue;
          }
          if (body[p] === '{') depth++;
          else if (body[p] === '}') depth--;
          p++;
        }
        return escapeMdxProse(
          body
            .slice(fm.index + fm[0].length, p - 1)
            .replace(/[{}]/g, '')
            .replace(/\s+/g, ' ')
            .trim(),
        );
      };
      const author = field('author');
      const title = field('title');
      const journal = field('journal') || field('booktitle') || field('publisher');
      const year = field('year');
      const parts = [author, title ? `*${title}*` : '', journal, year].filter(Boolean);
      entries.push(`- **[${key}]** ${parts.join('，') || key}`);
    }
    return entries.length > 0 ? `\n\n## 参考文献\n\n${entries.join('\n')}\n\n` : '';
  }

  // Headings
  if (cmd === 'chapter' || cmd === 'section') {
    if (ctx.suppressFirstHeading) {
      ctx.suppressFirstHeading = false;
      return '';
    }
    const titleNodes = getLastMandatoryArgNodes(node);
    const titleText = ctx.renderNodes(titleNodes, { inline: true, trim: true });
    return titleText ? `\n\n## ${titleText}\n\n` : '';
  }
  if (cmd === 'subsection') {
    const titleNodes = getLastMandatoryArgNodes(node);
    const titleText = ctx.renderNodes(titleNodes, { inline: true, trim: true });
    const level = ctx.page.role === 'chapter' ? '###' : '##';
    return titleText ? `\n\n${level} ${titleText}\n\n` : '';
  }
  if (cmd === 'subsubsection' || cmd === 'paragraph') {
    const titleNodes = getLastMandatoryArgNodes(node);
    const titleText = ctx.renderNodes(titleNodes, { inline: true, trim: true });
    const level = ctx.page.role === 'chapter' ? '####' : '###';
    return titleText ? `\n\n${level} ${titleText}\n\n` : '';
  }

  // \texorpdfstring{tex}{pdf} -> render tex
  if (cmd === 'texorpdfstring') {
    return ctx.renderNodes(getArgNodes(node, 0), { inline: true });
  }

  // Labels (page-level labels already captured in frontmatter; standalone labels stripped cleanly)
  if (cmd === 'label') {
    return '';
  }

  // Cross-references
  if (cmd === 'ref') {
    const target = nodesToPlainText(getLastMandatoryArgNodes(node));
    if (!target) return '';
    return `<Ref target="${escapeJsxAttr(target)}" />`;
  }
  if (cmd === 'eqref') {
    const target = nodesToPlainText(getLastMandatoryArgNodes(node));
    if (!target) return '';
    return `<Ref target="${escapeJsxAttr(target)}" variant="paren" />`;
  }
  if (cmd === 'pageref') {
    const target = nodesToPlainText(getLastMandatoryArgNodes(node));
    if (!target) return '';
    return `<Ref target="${escapeJsxAttr(target)}" variant="pageref" />`;
  }

  // Inline formatting
  if (cmd === 'textbf') {
    const inner = ctx.renderNodes(getLastMandatoryArgNodes(node), { inline: true, trim: true });
    return wrapInlineMarkdown('**', inner);
  }
  if (cmd === 'textit' || cmd === 'emph') {
    const inner = ctx.renderNodes(getLastMandatoryArgNodes(node), { inline: true, trim: true });
    return wrapInlineMarkdown('*', inner);
  }
  if (cmd === 'texttt' || cmd === 'nolinkurl' || cmd === 'lstinline') {
    let inner = nodesToPlainText(getLastMandatoryArgNodes(node));
    if (cmd === 'lstinline') {
      // Authors escape `\` as `\\` when \lstinline is nested inside a macro argument like \commentbox{...}
      inner = inner.replace(/\\\\/g, '\\');
    }
    return `\`${inner}\``;
  }
  if (cmd === 'centerline') {
    const inner = ctx.renderNodes(getLastMandatoryArgNodes(node), { inline: true, trim: true });
    return inner ? `\n\n<div className="eb-center">\n\n${inner}\n\n</div>\n\n` : '';
  }
  if (cmd === 'o') return 'ø';
  if (cmd === 'O') return 'Ø';
  if (cmd === 'textrm' || cmd === 'textsf' || cmd === 'textsc' || cmd === 'textup' || cmd === 'underline') {
    return ctx.renderNodes(getLastMandatoryArgNodes(node), { inline: true });
  }
  if (cmd === 'textcolor') {
    return ctx.renderNodes(getArgNodes(node, 1), { inline: true });
  }
  if (cmd === 'color') {
    return '';
  }

  // Links
  if (cmd === 'href') {
    const url = nodesToPlainText(getArgNodes(node, 0)).replace(/\\_/g, '_').replace(/\\%/g, '%');
    let label = ctx.renderNodes(getArgNodes(node, 1), { inline: true, trim: true }) || url;
    if (/^https?:\/\//i.test(label)) {
      const cleanLabel = label.replace(/\\_/g, '_').replace(/\\%/g, '%');
      return `<a href="${escapeJsxAttr(url)}" className="eb-url-link">${escapeMdxProse(cleanLabel)}</a>`;
    }
    return `[${label}](${url})`;
  }
  if (cmd === 'url') {
    const url = nodesToPlainText(getLastMandatoryArgNodes(node)).replace(/\\_/g, '_');
    return `[${url}](${url})`;
  }
  if (cmd === 'mailto' || cmd === 'email') {
    const addr = nodesToPlainText(getLastMandatoryArgNodes(node));
    return `[${addr}](mailto:${addr})`;
  }

  // Footnotes (native MDX components — works reliably inside math envs, lists, and CJK punctuation)
  if (cmd === 'footnote') {
    const content = ctx.renderNodes(getLastMandatoryArgNodes(node), { inline: true, trim: true });
    const fnId = ctx.addFootnote(content);
    return `<FootnoteRef id="${fnId}" />`;
  }
  if (cmd === 'footnotemark') {
    const nextId = ctx.reserveFootnoteMark();
    return `<FootnoteRef id="${nextId}" />`;
  }
  if (cmd === 'footnotetext') {
    const content = ctx.renderNodes(getLastMandatoryArgNodes(node), { inline: true, trim: true });
    ctx.resolveFootnoteText(content);
    return '';
  }

  // \includegraphics
  if (cmd === 'includegraphics') {
    const rawPath = nodesToPlainText(getLastMandatoryArgNodes(node));
    if (!rawPath) return '';
    const src = ctx.registerAsset(rawPath, line);
    return `<img src="${escapeJsxAttr(src)}" alt="" className="eb-inline-img" />`;
  }

  // \caption / \captionof outside handled figure
  if (cmd === 'caption' || cmd === 'captionof') {
    const content = ctx.renderNodes(getLastMandatoryArgNodes(node), { inline: true, trim: true });
    return content ? `\n<p className="eb-caption">${content}</p>\n` : '';
  }

  // \makecell inside tables
  if (cmd === 'makecell') {
    const inner = ctx.renderNodes(getLastMandatoryArgNodes(node), { inline: true, trim: true });
    return inner;
  }

  // \parbox{width}{content}
  if (cmd === 'parbox') {
    return ctx.renderNodes(getLastMandatoryArgNodes(node), { inline: true, trim: true });
  }

  // \ensuremath{...}
  if (cmd === 'ensuremath') {
    const raw = printRaw(getLastMandatoryArgNodes(node));
    const sanitized = sanitizeMathLatex(raw, ctx.project.macros, { display: false });
    return sanitized ? `$${sanitized}$` : '';
  }

  // Custom macro from preamble/usual_abbr.tex used in text mode (e.g. \F, \R, \C, \inner{a}{b})
  const customMacro = ctx.project.macros.get(cmd);
  if (customMacro) {
    // Non-math decorative table/box macros (e.g. \ccr{#1} color swatch in ElegantBook demo)
    if (/\\(?:makecell|rule|color|textcolor)\b/.test(customMacro.body)) {
      const argText = nodesToPlainText(getLastMandatoryArgNodes(node));
      return argText ? `\`${argText}\`` : '';
    }
    const expanded = expandMacroNodeToLatex(node, customMacro, ctx.project.macros);
    return expanded ? `$${expanded}$` : '';
  }

  // Accent macro directly in text (e.g. \'e)
  if (ACCENT_CMDS.has(cmd)) {
    const arg = nodesToPlainText(getLastMandatoryArgNodes(node));
    if (arg) {
      const resolved = resolveLatexAccent(cmd, arg);
      if (resolved) return resolved;
    }
    return arg;
  }

  // Standalone font switch outside group (e.g. \bf inside a paragraph)
  if (FONT_SWITCH_MACROS.has(cmd)) {
    return '';
  }

  return null;
}

/**
 * Layer 1: Render a primitive text/whitespace/parbreak node.
 */
export function renderGenericPrimitive(node: any, ctx: ConversionContext): string {
  if (!node) return '';

  switch (node.type) {
    case 'comment':
      return '';
    case 'parbreak':
      return '\n\n';
    case 'whitespace':
      return ' ';
    case 'string': {
      let text: string = node.content ?? '';
      // Convert LaTeX typography: --- -> ——, -- -> –, ~ -> space
      text = text
        .replace(/---/g, '——')
        .replace(/--/g, '–')
        .replace(/~/g, ' ');
      return escapeMdxProse(text);
    }
    case 'inlinemath':
      return renderInlineMathNode(node, ctx);
    case 'displaymath':
      return renderDisplayMathLatex(extractRawMathBody(node, ctx.source), ctx, {
        numbered: false,
        line: node.position?.start?.line,
      });
    case 'mathenv': {
      const env = typeof node.env === 'string' ? node.env : (node.env?.content ?? '');
      const line = node.position?.start?.line;
      if (env === 'equation') {
        const raw = extractRawMathBody(node, ctx.source);
        const lbl = extractLabelFromMathString(raw);
        return renderDisplayMathLatex(raw, ctx, {
          numbered: true,
          id: lbl ? normalizeLabelId(lbl) : undefined,
          rawLabel: lbl && lbl !== normalizeLabelId(lbl) ? lbl : undefined,
          line,
        });
      }
      if (env === 'equation*') {
        return renderDisplayMathLatex(extractRawMathBody(node, ctx.source), ctx, { numbered: false, line });
      }
      if (env === 'align') {
        return renderNumberedAlignEnv(node, ctx);
      }
      if (env === 'align*' || env === 'gather*' || env === 'multline*') {
        const raw = extractRawMathBody(node, ctx.source);
        const wrapper = env === 'gather*' ? 'gathered' : 'aligned';
        return renderDisplayMathLatex(`\\begin{${wrapper}}\n${raw}\n\\end{${wrapper}}`, ctx, {
          numbered: false,
          line,
        });
      }
      const rawFull =
        typeof node.position?.start?.offset === 'number' && typeof node.position?.end?.offset === 'number'
          ? ctx.source.slice(node.position.start.offset, node.position.end.offset)
          : printRaw(node);
      return renderDisplayMathLatex(rawFull, ctx, { numbered: false, line });
    }
    case 'verbatim':
    case 'verb': {
      const code = node.content ?? '';
      return `\`${code}\``;
    }
    default:
      return '';
  }
}
