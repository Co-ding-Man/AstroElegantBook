import crypto from 'node:crypto';
import { printRaw } from '@unified-latex/unified-latex-util-print-raw';
import { expandMacrosInMathString } from '../parser/latexParser.js';
import type { MacroDefinition } from '../types.js';

export function sha256Hex(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Escape prose text for MDX v3 so bare braces and angle brackets never trigger JSX parse errors.
 * Safe in both Markdown prose and JSX text children.
 */
export function escapeMdxProse(text: string): string {
  return text
    .replace(/``/g, '“')
    .replace(/''/g, '”')
    .replace(/\{/g, '&#123;')
    .replace(/\}/g, '&#125;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Escape a JSX string attribute value enclosed in double quotes.
 */
export function escapeJsxAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/\r?\n/g, ' ')
    .trim();
}

/**
 * Build a JSX attribute list string like ` id="foo" rawLabel="bar" numbered`.
 */
export function formatJsxAttrs(
  attrs: Record<string, string | number | boolean | undefined>,
): string {
  const parts: string[] = [];
  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined) continue;
    if (typeof val === 'boolean') {
      if (val) parts.push(key);
      else parts.push(`${key}={false}`);
    } else if (typeof val === 'number') {
      parts.push(`${key}={${val}}`);
    } else {
      parts.push(`${key}="${escapeJsxAttr(val)}"`);
    }
  }
  return parts.length > 0 ? ' ' + parts.join(' ') : '';
}

/**
 * Convert common LaTeX diacritic/accent macros inside text (e.g. \'e -> é, \"a -> ä, \v s -> š).
 */
const ACCENT_MAP: Record<string, Record<string, string>> = {
  "'": { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', c: 'ć', n: 'ń', s: 'ś', z: 'ź', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú', C: 'Ć' },
  '`': { a: 'à', e: 'è', i: 'ì', o: 'ò', u: 'ù', A: 'À', E: 'È', I: 'Ì', O: 'Ò', U: 'Ù' },
  '"': { a: 'ä', e: 'ë', i: 'ï', o: 'ö', u: 'ü', y: 'ÿ', A: 'Ä', E: 'Ë', I: 'Ï', O: 'Ö', U: 'Ü' },
  '^': { a: 'â', e: 'ê', i: 'î', o: 'ô', u: 'û', A: 'Â', E: 'Ê', I: 'Î', O: 'Ô', U: 'Û' },
  '~': { a: 'ã', n: 'ñ', o: 'õ', A: 'Ã', N: 'Ñ', O: 'Õ' },
  v: { c: 'č', s: 'š', z: 'ž', r: 'ř', C: 'Č', S: 'Š', Z: 'Ž' },
  c: { c: 'ç', C: 'Ç', s: 'ş', S: 'Ş' },
  '=': { a: 'ā', e: 'ē', i: 'ī', o: 'ō', u: 'ū' },
  u: { a: 'ă', g: 'ğ', u: 'ŭ' },
};

export function resolveLatexAccent(accentCmd: string, baseChar: string): string | null {
  const cleanBase = baseChar.trim().replace(/^\\i$/, 'i');
  const table = ACCENT_MAP[accentCmd];
  if (table && cleanBase in table) {
    return table[cleanBase];
  }
  return null;
}

/**
 * Sanitize and expand a LaTeX math string for KaTeX + remark-math compatibility.
 */
export function sanitizeMathLatex(
  rawLatex: string,
  macros: Map<string, MacroDefinition>,
  opts?: { display?: boolean },
): string {
  let s = rawLatex;

  // Strip % comments inside math (respecting \%)
  s = s
    .split(/\r?\n/)
    .map((line) => {
      let out = '';
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '%' && (i === 0 || line[i - 1] !== '\\')) break;
        out += line[i];
      }
      return out;
    })
    .join('\n');

  // Expand custom macros from usual_abbr.tex
  s = expandMacrosInMathString(s, macros);

  // Convert \ensuremath{...} inside math to its body
  s = s.replace(/\\ensuremath\{([^{}]*)\}/g, '$1');

  // Remove LaTeX-only layout commands unsupported by KaTeX
  s = s.replace(/\\allowbreak\b/g, '');
  s = s.replace(/\\renewcommand\*?\s*\{?\\arraystretch\}?\s*\{[^}]*\}/g, '');
  s = s.replace(/\\displaystyle\s*/g, '\\displaystyle ');
  s = s.replace(/\\nonumber\b/g, '');
  s = s.replace(/\\notag\b/g, '');
  s = s.replace(/\\label\{[^}]*\}/g, '');
  s = stripMacroWithBalancedBraces(s, 'tag');

  // Fix TeX shorthand \sqrt\mathrm{\pi} -> \sqrt{\mathrm{\pi}} for KaTeX
  s = s.replace(/\\sqrt\\(mathrm|mathbf|mathcal)\{([^{}]+)\}/g, '\\sqrt{\\$1{$2}}');

  // Strip ElegantBook theme color wrappers unsupported by KaTeX (e.g. \textcolor{second}\blacksquare)
  s = s.replace(/\\textcolor\{(?:main|second|third|structurecolor|coverlinecolor)\}\s*\\blacksquare/g, '\\blacksquare');
  s = s.replace(/\\textcolor\{(?:main|second|third|structurecolor|coverlinecolor)\}\{([^{}]*)\}/g, '$1');

  // Replace \begin{split}...\end{split} with \begin{aligned}...\end{aligned} for KaTeX display math
  if (opts?.display) {
    s = s.replace(/\\begin\{split\}/g, '\\begin{aligned}');
    s = s.replace(/\\end\{split\}/g, '\\end{aligned}');
    s = s.replace(/\\begin\{align\*?\}/g, '\\begin{aligned}');
    s = s.replace(/\\end\{align\*?\}/g, '\\end{aligned}');
    s = s.replace(/\\begin\{equation\*?\}/g, '');
    s = s.replace(/\\end\{equation\*?\}/g, '');
  }

  // Handle \frac1\alpha or \frac12 -> valid KaTeX, keep as-is
  // Clean up excessive blank lines inside display math (blank lines break remark-math $$ blocks!)
  s = s.replace(/\n\s*\n/g, '\n');

  if (!opts?.display) {
    // Inline math must not span blank lines; collapse newlines to single spaces
    s = s.replace(/\s*\r?\n\s*/g, ' ');
  }

  return s.trim();
}

function stripMacroWithBalancedBraces(input: string, macroName: string): string {
  const re = new RegExp(`\\\\${macroName}\\*?\\s*\\{`, 'g');
  let out = '';
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input)) !== null) {
    out += input.slice(lastIdx, m.index);
    const braceStart = m.index + m[0].length - 1;
    let depth = 0;
    let endIdx = input.length;
    for (let i = braceStart; i < input.length; i++) {
      if (input[i] === '\\') {
        i += 1;
        continue;
      }
      if (input[i] === '{') depth += 1;
      else if (input[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          endIdx = i + 1;
          break;
        }
      }
    }
    lastIdx = endIdx;
    re.lastIndex = endIdx;
  }
  out += input.slice(lastIdx);
  return out;
}

/**
 * Convert a blkarray `blockarray` environment inside math into a KaTeX-compatible `\begin{array}`.
 */
export function convertBlockarrayToKatex(rawMath: string): { latex: string; converted: boolean } {
  if (!rawMath.includes('\\begin{blockarray}')) {
    return { latex: rawMath, converted: false };
  }

  const out = rawMath.replace(
    /\\begin\{blockarray\}\{([^}]+)\}([\s\S]*?)\\end\{blockarray\}/g,
    (_full, _cols: string, inner: string) => {
      // Extract header row (before \begin{block}) and block rows (inside \begin{block}{spec}...\end{block})
      const blockMatch = inner.match(/([\s\S]*?)\\begin\{block\}\{([^}]+)\}([\s\S]*?)\\end\{block\}([\s\S]*)/);
      if (!blockMatch) {
        return `\\begin{array}{c}\n${inner.trim()}\n\\end{array}`;
      }
      const headerRaw = blockMatch[1].trim();
      const bodyRaw = blockMatch[3].trim();

      // Parse rows cleanly
      const parseRow = (rowStr: string) =>
        rowStr
          .replace(/\\\\\s*$/, '')
          .split('&')
          .map((c) => c.trim());

      const headerCells = headerRaw ? parseRow(headerRaw) : [];
      const bodyRows = bodyRaw
        .split(/\\\\/)
        .map((r) => r.trim())
        .filter(Boolean)
        .map(parseRow);

      if (bodyRows.length === 0) {
        return `\\begin{array}{c}\n${inner.trim()}\n\\end{array}`;
      }

      // Separate left-margin column (col 0) and matrix columns (cols 1..end)
      const leftLabels = bodyRows.map((r) => r[0] ?? '');
      const matrixCols = bodyRows.map((r) => r.slice(1).filter((c, i, arr) => {
        // Trim trailing empty spacer column if all rows have empty first/last spacer
        return !(i === 0 && c === '' && arr.length > 2) && !(i === arr.length - 1 && c === '' && arr.length > 2);
      }));
      const colCount = Math.max(...matrixCols.map((r) => r.length), 1);
      const colSpec = 'c'.repeat(colCount);

      // Build top labels aligned above matrix
      const topLabels = headerCells.slice(1).filter((c, i, arr) => {
        return !(i === 0 && c === '' && arr.length > 2) && !(i === arr.length - 1 && c === '' && arr.length > 2);
      });

      const leftArray = `\\begin{array}{c} ${leftLabels.join(' \\\\ ')} \\end{array}`;
      const mainMatrix = `\\left(\\begin{array}{${colSpec}} ${matrixCols.map((r) => r.join(' & ')).join(' \\\\ ')} \\end{array}\\right)`;

      if (topLabels.some(Boolean)) {
        const topArray = `\\begin{array}{${colSpec}} ${topLabels.join(' & ')} \\end{array}`;
        return `\\begin{array}{cc} & ${topArray} \\\\ ${leftArray} & ${mainMatrix} \\end{array}`;
      }
      return `${leftArray} ${mainMatrix}`;
    },
  );

  return { latex: out, converted: out !== rawMath };
}

export interface ParsedIndexData {
  term: string;
  subterm?: string;
  display?: string;
  sortKey?: string;
  group: 'main' | 'symbol';
  see?: string;
  range?: 'start' | 'end';
}

/**
 * Parse LaTeX \index[group]{spec} syntax:
 * - `sort@display`
 * - `term!subterm` (each part may contain `sort@display`)
 * - `term|see{target}`
 * - `term|(` / `term|)` (makeindex page-range delimiters)
 */
export function parseIndexSpec(
  rawSpec: string,
  groupOpt: string | undefined,
  macros: Map<string, MacroDefinition>,
): ParsedIndexData {
  const group: 'main' | 'symbol' = groupOpt?.trim() === 'symidx' ? 'symbol' : 'main';
  let spec = rawSpec.trim();
  let see: string | undefined;
  let range: 'start' | 'end' | undefined;

  // Extract |see{...}
  const seeMatch = spec.match(/\|see\{([\s\S]+)\}\s*$/);
  if (seeMatch) {
    see = cleanIndexDisplay(seeMatch[1], macros);
    spec = spec.slice(0, seeMatch.index).trim();
  }

  // Extract makeindex range delimiters `|(` or `|)`
  const rangeMatch = spec.match(/\|([()])\s*$/);
  if (rangeMatch) {
    range = rangeMatch[1] === '(' ? 'start' : 'end';
    spec = spec.slice(0, rangeMatch.index).trim();
  }

  // Split by unescaped '!' into term and optional subterm
  const parts = splitTopLevel(spec, '!');
  const mainPart = parseSortDisplay(parts[0] ?? '', macros);
  const subPart = parts.length > 1 ? parseSortDisplay(parts.slice(1).join('!'), macros) : undefined;

  const term = mainPart.display;
  const subterm = subPart?.display;
  const display = subPart ? subPart.display : mainPart.display;
  const sortKey = subPart
    ? `${mainPart.sortKey}!${subPart.sortKey}`
    : mainPart.sortKey;

  return {
    term,
    subterm,
    display,
    sortKey,
    group,
    see,
    range,
  };
}

function splitTopLevel(str: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inMath = false;
  let cur = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\\' && i + 1 < str.length) {
      cur += ch + str[i + 1];
      i += 1;
      continue;
    }
    if (ch === '$') inMath = !inMath;
    else if (ch === '{') depth += 1;
    else if (ch === '}') depth = Math.max(0, depth - 1);

    if (ch === sep && depth === 0 && !inMath) {
      parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  parts.push(cur);
  return parts;
}

function parseSortDisplay(
  part: string,
  macros: Map<string, MacroDefinition>,
): { sortKey: string; display: string } {
  const idx = findUnescapedAt(part);
  if (idx >= 0) {
    const sortKey = part.slice(0, idx).trim();
    const display = cleanIndexDisplay(part.slice(idx + 1).trim(), macros);
    return { sortKey: sortKey || display, display };
  }
  const display = cleanIndexDisplay(part.trim(), macros);
  return { sortKey: display, display };
}

function findUnescapedAt(str: string): number {
  let depth = 0;
  let inMath = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '$') inMath = !inMath;
    else if (ch === '{') depth += 1;
    else if (ch === '}') depth = Math.max(0, depth - 1);
    if (ch === '@' && depth === 0 && !inMath) return i;
  }
  return -1;
}

function unwrapEnsureMathToInlineMath(input: string): string {
  const re = /\\ensuremath\s*\{/g;
  let out = '';
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input)) !== null) {
    out += input.slice(lastIdx, m.index);
    const braceStart = m.index + m[0].length - 1;
    let depth = 0;
    let endIdx = -1;
    for (let i = braceStart; i < input.length; i++) {
      if (input[i] === '\\') {
        i += 1;
        continue;
      }
      if (input[i] === '{') depth += 1;
      else if (input[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
    if (endIdx < 0) {
      out += input.slice(m.index);
      lastIdx = input.length;
      break;
    }
    const inner = input.slice(braceStart + 1, endIdx).trim();
    out += `$${inner}$`;
    lastIdx = endIdx + 1;
    re.lastIndex = lastIdx;
  }
  out += input.slice(lastIdx);
  return out;
}

function cleanIndexDisplay(raw: string, macros: Map<string, MacroDefinition>): string {
  let s = raw.trim();
  // Convert \ensuremath{\textcolor{<themeColor>}{\blacksquare}} (with or without braces) -> $\blacksquare$
  s = s.replace(
    /\\ensuremath\{\s*\\textcolor\{(?:main|second|third|structurecolor|coverlinecolor)\}\s*\{?\s*\\blacksquare\s*\}?\s*\}/g,
    '$\\blacksquare$',
  );
  // Convert any remaining \ensuremath{...} (including nested braces) into $...$
  s = unwrapEnsureMathToInlineMath(s);
  // Convert accents like {\'e} and Nordic {\o}/{\O} (e.g. J{\o}rgen)
  s = s.replace(/\{\\(['`"^~vc=u])\s*([a-zA-Z])\}/g, (_m, cmd, ch) => resolveLatexAccent(cmd, ch) ?? ch);
  s = s.replace(/\{\\o\s*\}/g, 'ø').replace(/\{\\O\s*\}/g, 'Ø');
  // Convert \textit{...}, \textbf{...} inside index display
  s = s.replace(/\\textit\{([^{}]+)\}/g, '$1');
  s = s.replace(/\\textbf\{([^{}]+)\}/g, '$1');
  // Expand macros inside $...$ segments (also strips theme \textcolor inside math)
  s = s.replace(/\$([^$]+)\$/g, (_m, math) => `$${sanitizeMathLatex(math, macros)}$`);
  return s.replace(/\s+/g, ' ').trim();
}

/**
 * Check whether an AST node array contains any LaTeX math or rich formatting that requires
 * `<Fragment slot="title">` instead of a plain `title="..."` attribute.
 */
export function hasRichTitleContent(nodes: any[]): boolean {
  for (const n of nodes) {
    if (!n) continue;
    if (n.type === 'inlinemath' || n.type === 'displaymath' || n.type === 'mathenv') {
      return true;
    }
    if (n.type === 'macro') {
      const name = n.content;
      if (
        name === 'textbf' ||
        name === 'textit' ||
        name === 'emph' ||
        name === 'bf' ||
        name === 'it' ||
        name === 'ref' ||
        name === 'eqref' ||
        name === 'ensuremath'
      ) {
        return true;
      }
      if (Array.isArray(n.args)) {
        for (const a of n.args) {
          if (a?.content && hasRichTitleContent(a.content)) return true;
        }
      }
    }
    if (n.type === 'group' && Array.isArray(n.content)) {
      if (hasRichTitleContent(n.content)) return true;
    }
  }
  return false;
}

/**
 * Extract plain string from AST nodes (for labels, paths, simple identifiers).
 */
export function nodesToPlainText(nodes: any[]): string {
  return printRaw(nodes).trim();
}

/**
 * Convert LaTeX English quotes (``...'' ) into typographic quotes outside code and math blocks
 * so Markdown never misinterprets double backticks as inline code spans (preserving f''(x) in math).
 * Also cleans spurious spaces between adjacent CJK punctuation marks and between full-width
 * punctuation and adjacent CJK/Latin/digit/inline-math tokens (per W3C clreq).
 */
function normalizeProseTypographyOutsideMath(mdx: string): string {
  const tokenRe = /(```[\s\S]*?```|\$\$[\s\S]+?\$\$|\$(?:\\.|[^$\\])+\$|<[^>]+>)/g;
  const CJK_PUNC_ALL = '。，、；：！？（）【】《》“”‘’—…';
  const CJK_PUNC_CLOSE = '。，、；：！？）】》”’';
  const CJK_PUNC_OPEN = '（【《“‘';

  const cleanProse = (seg: string): string =>
    seg
      .replace(/(?<!`)``(?!`)/g, '“')
      .replace(/''/g, '”')
      // Remove spaces between two CJK punctuation marks (e.g. "、 “" -> "、“", "。 “" -> "。“")
      .replace(new RegExp(`([${CJK_PUNC_ALL}])[ \\t]+([${CJK_PUNC_ALL}])`, 'g'), '$1$2')
      // Repeat once in case of 3 consecutive punctuation marks separated by spaces
      .replace(new RegExp(`([${CJK_PUNC_ALL}])[ \\t]+([${CJK_PUNC_ALL}])`, 'g'), '$1$2')
      // Remove spaces before CJK closing punctuation (e.g. "向量 。" -> "向量。")
      .replace(new RegExp(`([^\\s\\n])[ \\t]+([${CJK_PUNC_CLOSE}])`, 'g'), '$1$2')
      // Remove spaces after CJK opening punctuation (e.g. "（ 见" -> "（见")
      .replace(new RegExp(`([${CJK_PUNC_OPEN}])[ \\t]+([^\\s\\n])`, 'g'), '$1$2')
      // Remove spaces between full-width CJK punctuation and adjacent CJK chars / digits (e.g. "。 2" -> "。2" only on same line; preserves list items at line start!)
      .replace(new RegExp(`([${CJK_PUNC_ALL}])[ \\t]+([\\u4e00-\\u9fff\\u3400-\\u4dbf0-9A-Za-z])`, 'g'), '$1$2')
      .replace(new RegExp(`([\\u4e00-\\u9fff\\u3400-\\u4dbf])[ \\t]+([${CJK_PUNC_ALL}])`, 'g'), '$1$2');

  let out = '';
  let last = 0;
  for (const m of mdx.matchAll(tokenRe)) {
    const idx = m.index ?? 0;
    if (idx > last) {
      out += cleanProse(mdx.slice(last, idx));
    }
    const tok = m[0];
    // Trim stray horizontal space between full-width punctuation and immediately following inline $math$
    if (tok.startsWith('$') && !tok.startsWith('$$') && new RegExp(`[${CJK_PUNC_ALL}][ \\t]+$`).test(out)) {
      out = out.replace(/[ \t]+$/, '');
    }
    out += tok;
    last = idx + tok.length;
  }
  if (last < mdx.length) {
    out += cleanProse(mdx.slice(last));
  }
  // Convert Chinese page-ref boilerplate `第 <Ref target="..." variant="pageref" /> 页` -> `<Ref target="..." variant="title" />`
  out = out.replace(/第\s*<Ref\s+target="([^"]+)"\s+variant="pageref"\s*\/>\s*页/g, '<Ref target="$1" variant="title" />');
  return out;
}

/**
 * Normalize blank lines and ensure clean MDX spacing.
 */
export function normalizeMdxOutput(mdx: string): string {
  return (
    normalizeProseTypographyOutsideMath(mdx)
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  );
}
