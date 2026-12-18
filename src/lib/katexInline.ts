import katex from 'katex';

const CJK_CHAR_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const LATIN_DIGIT_RE = /[A-Za-z0-9]/;
const CJK_LATIN_BOUNDARY_RE = /([\u4e00-\u9fff\u3400-\u4dbf])([A-Za-z0-9])|([A-Za-z0-9])([\u4e00-\u9fff\u3400-\u4dbf])/g;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeWithCjkGap(text: string): string {
  const escaped = escapeHtml(text);
  return escaped.replace(CJK_LATIN_BOUNDARY_RE, (_m, a, b, c, d) => {
    if (a && b) return `${a}<span class="eb-cjk-gap" aria-hidden="true"></span>${b}`;
    return `${c}<span class="eb-cjk-gap" aria-hidden="true"></span>${d}`;
  });
}

function needsGap(ch: string | undefined): boolean {
  if (!ch) return false;
  return CJK_CHAR_RE.test(ch) || LATIN_DIGIT_RE.test(ch);
}

/**
 * Strip LaTeX math delimiters and basic formatting commands into clean plain text
 * suitable for `<title>` tags and `aria-label` attributes.
 */
export function stripLatexForPlainText(input: string | undefined): string {
  if (!input) return '';
  return input
    .replace(/\$\$([\s\S]+?)\$\$/g, '$1')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/\\(?:mathbf|mathcal|mathbb|mathrm|text|operatorname|boldsymbol)\{([^}]*)\}/g, '$1')
    .replace(/\\([a-zA-Z]+)/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Safely renders inline/display KaTeX math ($...$ / $$...$$) inside plain text strings
 * (such as page titles, TOC items, environment titles, figure captions, and index entries),
 * escaping non-math text segments and applying CJK–Math / CJK–Latin spacing.
 */
export function renderInlineMathHtml(input: string | undefined): string {
  if (!input) return '';

  const tokenRegex = /(\$\$[\s\S]+?\$\$|\$(?:\\.|[^$\\])+\$)/g;
  let result = '';
  let lastIndex = 0;

  for (const match of input.matchAll(tokenRegex)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      result += escapeWithCjkGap(input.slice(lastIndex, idx));
    }

    const token = match[0];
    const isDisplay = token.startsWith('$$') && token.endsWith('$$');
    const formula = isDisplay ? token.slice(2, -2) : token.slice(1, -1);

    const prevChar = idx > 0 ? input[idx - 1] : undefined;
    const nextChar = idx + token.length < input.length ? input[idx + token.length] : undefined;
    const gapBefore = !isDisplay && needsGap(prevChar);
    const gapAfter = !isDisplay && needsGap(nextChar);

    try {
      const rendered = katex.renderToString(formula, {
        displayMode: isDisplay,
        throwOnError: false,
        strict: false,
        trust: true,
      });
      if (gapBefore || gapAfter) {
        const cls = [
          'eb-katex-inline',
          gapBefore ? 'eb-katex-inline--gap-before' : '',
          gapAfter ? 'eb-katex-inline--gap-after' : '',
        ]
          .filter(Boolean)
          .join(' ');
        result += `<span class="${cls}">${rendered}</span>`;
      } else {
        result += rendered;
      }
    } catch {
      result += escapeWithCjkGap(token);
    }

    lastIndex = idx + token.length;
  }

  if (lastIndex < input.length) {
    result += escapeWithCjkGap(input.slice(lastIndex));
  }

  return result;
}
