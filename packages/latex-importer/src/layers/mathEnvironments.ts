import { printRaw } from '@unified-latex/unified-latex-util-print-raw';
import { normalizeLabelId } from '@eb/book-core';
import type { ConversionContext } from '../types.js';
import { convertBlockarrayToKatex, formatJsxAttrs, sanitizeMathLatex } from './utils.js';

/**
 * Extract the exact raw inner LaTeX string of a math AST node directly from the normalized source,
 * avoiding unified-latex printRaw re-tokenization quirks (e.g. \frac32, % comments inside split).
 */
export function extractRawMathBody(node: any, source: string): string {
  const start = node?.position?.start?.offset;
  const end = node?.position?.end?.offset;
  if (typeof start === 'number' && typeof end === 'number' && end > start && end <= source.length) {
    const raw = source.slice(start, end);
    if (node.type === 'inlinemath') {
      if (raw.startsWith('$') && raw.endsWith('$')) return raw.slice(1, -1);
      if (raw.startsWith('\\(') && raw.endsWith('\\)')) return raw.slice(2, -2);
    }
    if (node.type === 'displaymath') {
      if (raw.startsWith('\\[') && raw.endsWith('\\]')) return raw.slice(2, -2);
      if (raw.startsWith('$$') && raw.endsWith('$$')) return raw.slice(2, -2);
    }
    if (node.type === 'mathenv' || node.type === 'environment') {
      const envName = typeof node.env === 'string' ? node.env : (node.env?.content ?? '');
      const beginRe = new RegExp(`^\\\\begin\\{${envName.replace(/\*/g, '\\*')}\\}`);
      const endRe = new RegExp(`\\\\end\\{${envName.replace(/\*/g, '\\*')}\\}$`);
      if (beginRe.test(raw) && endRe.test(raw)) {
        return raw.replace(beginRe, '').replace(endRe, '');
      }
    }
  }
  return printRaw(node.content ?? []);
}

/**
 * Render an inline math node `$...$` cleanly.
 */
export function renderInlineMathNode(node: any, ctx: ConversionContext): string {
  const raw = extractRawMathBody(node, ctx.source);
  const sanitized = sanitizeMathLatex(raw, ctx.project.macros, { display: false });
  if (!sanitized) return '';
  return `$${sanitized}$`;
}

/**
 * Render a display math block `$$...$$`, handling `blockarray` fallback gracefully.
 */
export function renderDisplayMathLatex(
  rawLatex: string,
  ctx: ConversionContext,
  opts?: { numbered?: boolean; id?: string; rawLabel?: string; line?: number },
): string {
  let latex = rawLatex;
  if (latex.includes('\\begin{blockarray}')) {
    const conv = convertBlockarrayToKatex(latex);
    latex = conv.latex;
    ctx.addDiagnostic(
      'BLOCKARRAY_FALLBACK',
      'info',
      'Converted blkarray `blockarray` environment to KaTeX-compatible array matrix.',
      { line: opts?.line, excerpt: rawLatex.slice(0, 200) },
    );
  }
  const sanitized = sanitizeMathLatex(latex, ctx.project.macros, { display: true });
  if (!sanitized) return '';
  const mathBlock = `$$\n${sanitized}\n$$`;

  if (opts?.numbered) {
    const attrs = formatJsxAttrs({
      id: opts.id,
      rawLabel: opts.rawLabel,
      numbered: true,
    });
    return `\n\n<Equation${attrs}>\n\n${mathBlock}\n\n</Equation>\n\n`;
  }
  return `\n\n${mathBlock}\n\n`;
}

/**
 * Extract first `\label{...}` from a raw math string.
 */
export function extractLabelFromMathString(raw: string): string | undefined {
  const m = raw.match(/\\label\{([^}]+)\}/);
  return m ? m[1].trim() : undefined;
}

/**
 * Split an `align` environment body by top-level `\\` (respecting nested `\begin{...}...\end{...}`).
 */
function splitAlignLines(rawBody: string): string[] {
  const lines: string[] = [];
  let cur = '';
  let envDepth = 0;
  let i = 0;
  while (i < rawBody.length) {
    if (rawBody.startsWith('\\begin{', i)) {
      envDepth += 1;
      cur += '\\begin{';
      i += 7;
      continue;
    }
    if (rawBody.startsWith('\\end{', i)) {
      envDepth = Math.max(0, envDepth - 1);
      cur += '\\end{';
      i += 5;
      continue;
    }
    if (envDepth === 0 && rawBody[i] === '\\' && rawBody[i + 1] === '\\') {
      // Skip optional [spacing] after \\
      let j = i + 2;
      while (j < rawBody.length && /\s/.test(rawBody[j])) j++;
      if (rawBody[j] === '[') {
        const close = rawBody.indexOf(']', j);
        if (close > j) j = close + 1;
      }
      lines.push(cur.trim());
      cur = '';
      i = j;
      continue;
    }
    cur += rawBody[i];
    i += 1;
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines.filter(Boolean);
}

/**
 * Handle numbered `align` environment:
 * - Respects `\nonumber` / `\notag` on individual lines.
 * - If 0 numbered lines -> plain display `aligned`.
 * - If 1 numbered line -> single `<Equation id="..." rawLabel="..." numbered>` wrapping full `aligned`.
 * - If >1 numbered lines -> emit grouped `<Equation>` per numbered line so every `\label` receives its exact own sequential equation number!
 */
export function renderNumberedAlignEnv(node: any, ctx: ConversionContext): string {
  const rawBody = extractRawMathBody(node, ctx.source);
  const line = node.position?.start?.line;
  const rows = splitAlignLines(rawBody);

  interface AlignRowInfo {
    raw: string;
    isNumbered: boolean;
    label?: string;
  }

  const rowInfos: AlignRowInfo[] = rows.map((r) => {
    const isSuppressed = /\\(?:nonumber|notag)\b/.test(r);
    const label = extractLabelFromMathString(r);
    return {
      raw: r,
      isNumbered: !isSuppressed,
      label,
    };
  });

  const numberedRows = rowInfos.filter((r) => r.isNumbered);
  if (numberedRows.length === 0) {
    return renderDisplayMathLatex(`\\begin{aligned}\n${rawBody}\n\\end{aligned}`, ctx, {
      numbered: false,
      line,
    });
  }

  if (numberedRows.length === 1) {
    const lbl = numberedRows[0].label;
    return renderDisplayMathLatex(`\\begin{aligned}\n${rawBody}\n\\end{aligned}`, ctx, {
      numbered: true,
      id: lbl ? normalizeLabelId(lbl) : undefined,
      rawLabel: lbl,
      line,
    });
  }

  // Multiple numbered lines: group preceding unnumbered rows with each numbered row
  const blocks: string[] = [];
  let acc: string[] = [];
  for (const row of rowInfos) {
    acc.push(row.raw);
    if (row.isNumbered) {
      const inner = acc.length > 1 ? `\\begin{aligned}\n${acc.join(' \\\\\n')}\n\\end{aligned}` : acc[0].replace(/&/g, '');
      blocks.push(
        renderDisplayMathLatex(inner, ctx, {
          numbered: true,
          id: row.label ? normalizeLabelId(row.label) : undefined,
          rawLabel: row.label,
          line,
        }),
      );
      acc = [];
    }
  }
  if (acc.length > 0) {
    const inner = acc.length > 1 ? `\\begin{aligned}\n${acc.join(' \\\\\n')}\n\\end{aligned}` : acc[0].replace(/&/g, '');
    blocks.push(renderDisplayMathLatex(inner, ctx, { numbered: false, line }));
  }

  return blocks.join('\n');
}
