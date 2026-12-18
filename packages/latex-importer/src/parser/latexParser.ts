import { getParser } from '@unified-latex/unified-latex-util-parse';
import { printRaw } from '@unified-latex/unified-latex-util-print-raw';
import type { MacroDefinition } from '../types.js';

export type LatexAstNode = any;
export type LatexRootNode = { type: 'root'; content: LatexAstNode[] };

/**
 * Configure a unified-latex parser with all standard, ElegantBook, and custom macro/environment signatures.
 */
export function createLatexParser(macros?: Map<string, MacroDefinition>) {
  const macroSpecs: Record<string, { signature: string }> = {
    // Structural & headings
    chapter: { signature: 's o m' },
    section: { signature: 's o m' },
    subsection: { signature: 's o m' },
    subsubsection: { signature: 's o m' },
    paragraph: { signature: 's o m' },
    texorpdfstring: { signature: 'm m' },
    addcontentsline: { signature: 'm m m' },
    addtocontents: { signature: 'm m' },
    markboth: { signature: 'm m' },
    phantomsection: { signature: '' },

    // Labels, refs, indices
    label: { signature: 'm' },
    ref: { signature: 'm' },
    eqref: { signature: 'm' },
    pageref: { signature: 'm' },
    index: { signature: 'o m' },

    // Inline formatting & links
    textbf: { signature: 'm' },
    textit: { signature: 'm' },
    emph: { signature: 'm' },
    texttt: { signature: 'm' },
    textrm: { signature: 'm' },
    textsf: { signature: 'm' },
    textsc: { signature: 'm' },
    textup: { signature: 'm' },
    underline: { signature: 'm' },
    textcolor: { signature: 'm m' },
    color: { signature: 'm' },
    href: { signature: 'm m' },
    url: { signature: 'm' },
    nolinkurl: { signature: 'm' },
    mailto: { signature: 'm' },
    email: { signature: 'm' },
    ensuremath: { signature: 'm' },
    parencite: { signature: 'o m' },
    rule: { signature: 'o m m' },
    lipsum: { signature: 'o' },

    // Footnotes
    footnote: { signature: 'o m' },
    footnotemark: { signature: 'o' },
    footnotetext: { signature: 'o m' },

    // Figures & boxes
    commentbox: { signature: 'm' },
    includegraphics: { signature: 'o m' },
    caption: { signature: 's o m' },
    captionof: { signature: 's m o m' },
    parbox: { signature: 'o m m' },
    rotatebox: { signature: 'o m m' },
    multirow: { signature: 'm m m' },
    multicolumn: { signature: 'm m m' },
    makecell: { signature: 'o m' },

    // Spacing & layout
    hspace: { signature: 's m' },
    vspace: { signature: 's m' },
    enlargethispage: { signature: 's m' },
    baselineskip: { signature: '' },
    linebreak: { signature: 'o' },
    renewcommand: { signature: 's m o m' },
    arraystretch: { signature: '' },
    centerline: { signature: 'm' },
    lstinline: { signature: 'o m' },
    adftripleflourishleft: { signature: '' },
    adftripleflourishright: { signature: '' },
    o: { signature: '' },
    O: { signature: '' },
    setstretch: { signature: 'm' },
    setlength: { signature: 'm m' },
    setcellgapes: { signature: 'm' },
    makegapedcells: { signature: '' },
    qedsinglesymbol: { signature: '' },
    tcbbreak: { signature: '' },
    pagebreak: { signature: 'o' },
    newpage: { signature: '' },
    clearpage: { signature: '' },
    cleardoublepage: { signature: '' },
    vfill: { signature: '' },
    hfill: { signature: '' },
    noindent: { signature: '' },
    centering: { signature: '' },
    raggedright: { signature: '' },
    raggedleft: { signature: '' },
    LaTeX: { signature: '' },
    TeX: { signature: '' },
    CTeX: { signature: '' },
    hologo: { signature: 'm' },
    datechange: { signature: 'm m' },
    question: { signature: 'm' },
    cprotect: { signature: '' },
    cite: { signature: 'o m' },
    nocite: { signature: 'm' },
    printbibliography: { signature: 'o' },
    ebibname: { signature: '' },
    appendix: { signature: '' },
    songti: { signature: '' },
    heiti: { signature: '' },
    kaishu: { signature: '' },
    fangsong: { signature: '' },
    ebverbatimblock: { signature: 'm' },
    ebverbatiminline: { signature: 'm' },
  };

  // Register custom macros from usual_abbr.tex so unified-latex attaches their arguments properly!
  if (macros) {
    for (const [name, def] of macros) {
      if (name in macroSpecs) continue;
      if (def.numArgs === 0) {
        macroSpecs[name] = { signature: '' };
      } else {
        macroSpecs[name] = { signature: Array(def.numArgs).fill('m').join(' ') };
      }
    }
  }

  const envSpecs: Record<string, { signature: string }> = {
    // ElegantBook theorem-like environments: parse optional [title] with balanced nested brackets
    theorem: { signature: 'o' },
    'theorem*': { signature: 'o' },
    definition: { signature: 'o' },
    'definition*': { signature: 'o' },
    lemma: { signature: 'o' },
    'lemma*': { signature: 'o' },
    proposition: { signature: 'o' },
    'proposition*': { signature: 'o' },
    corollary: { signature: 'o' },
    'corollary*': { signature: 'o' },
    axiom: { signature: 'o' },
    'axiom*': { signature: 'o' },
    postulate: { signature: 'o' },
    'postulate*': { signature: 'o' },
    notation: { signature: 'o' },
    'notation*': { signature: 'o' },
    example: { signature: 'o' },
    'example*': { signature: 'o' },
    examp: { signature: 'o' },
    'examp*': { signature: 'o' },
    special1: { signature: 'o' },
    'special1*': { signature: 'o' },
    proof: { signature: 'o' },
    'proof*': { signature: 'o' },
    remark: { signature: 'o' },
    hint: { signature: 'o' },
    stepbox: { signature: 'o' },
    note: { signature: 'o' },
    exercise: { signature: 'o' },
    'exercise*': { signature: 'o' },
    problem: { signature: 'o' },
    'problem*': { signature: 'o' },
    solution: { signature: 'o' },
    property: { signature: 'o' },
    'property*': { signature: 'o' },
    conclusion: { signature: 'o' },
    assumption: { signature: 'o' },
    introduction: { signature: 'o' },
    change: { signature: 'o' },

    // Lists
    itemize: { signature: 'o' },
    enumerate: { signature: 'o' },
    problemset: { signature: 'o' },

    // Figures & boxes
    artworkfigure: { signature: 'o m m o o' },
    wrapfigure: { signature: 'o m o m' },
    figure: { signature: 'o' },
    'figure*': { signature: 'o' },
    table: { signature: 'o' },
    'table*': { signature: 'o' },
    tabular: { signature: 'o m' },
    'tabular*': { signature: 'm o m' },
    minipage: { signature: 'o m' },
    tcolorbox: { signature: 'o' },
    tikzpicture: { signature: 'o' },
    scope: { signature: 'o' },
  };

  return getParser({
    macros: macroSpecs,
    environments: envSpecs,
  });
}

/**
 * Escape unescaped `%` inside the first `{...}` URL argument of `\href{...}` and `\url{...}`
 * so unified-latex does not treat URL percent-encodings (e.g. `Ren%C3%A9`) as LaTeX comments.
 */
export function escapePercentInUrlMacros(source: string): string {
  if (!source.includes('\\href') && !source.includes('\\url')) return source;
  let out = '';
  let i = 0;
  while (i < source.length) {
    // Skip real line comments outside \href/\url
    if (source[i] === '%' && (i === 0 || source[i - 1] !== '\\')) {
      const nl = source.indexOf('\n', i);
      if (nl === -1) {
        out += source.slice(i);
        break;
      }
      out += source.slice(i, nl + 1);
      i = nl + 1;
      continue;
    }

    if (source.startsWith('\\href', i) || source.startsWith('\\url', i)) {
      const cmdLen = source.startsWith('\\href', i) ? 5 : 4;
      const nextCh = source[i + cmdLen];
      if (!nextCh || !/[a-zA-Z@]/.test(nextCh)) {
        out += source.slice(i, i + cmdLen);
        let cur = i + cmdLen;
        while (cur < source.length && (source[cur] === ' ' || source[cur] === '\t')) {
          out += source[cur++];
        }
        if (source[cur] === '{') {
          let depth = 0;
          let urlBuf = '';
          while (cur < source.length) {
            const ch = source[cur];
            if (ch === '\\' && cur + 1 < source.length) {
              urlBuf += ch + source[cur + 1];
              cur += 2;
              continue;
            }
            if (ch === '{') {
              depth++;
              urlBuf += ch;
            } else if (ch === '}') {
              depth--;
              urlBuf += ch;
              if (depth === 0) {
                cur++;
                break;
              }
            } else if (ch === '%') {
              urlBuf += '\\%';
            } else {
              urlBuf += ch;
            }
            cur++;
          }
          out += urlBuf;
          i = cur;
          continue;
        }
      }
    }

    out += source[i++];
  }
  return out;
}

/**
 * Extract verbatim code environments (`lstlisting`, `verbatim`, `Verbatim`, `minted`) and
 * non-brace inline code macros (`\lstinline|...|`, `\verb|...|`) BEFORE unified-latex parsing,
 * replacing them with `\ebverbatimblock{i}` / `\ebverbatiminline{i}` placeholders so code samples
 * containing `\begin{theorem}`, `% comments`, or `\chapter` are never parsed as live LaTeX.
 */
export function protectVerbatimContent(source: string): {
  source: string;
  verbatimBlocks: Array<{ lang: string; code: string }>;
  verbatimInlines: string[];
} {
  const verbatimBlocks: Array<{ lang: string; code: string }> = [];
  const verbatimInlines: string[] = [];

  let out = '';
  let i = 0;
  const len = source.length;

  while (i < len) {
    // Preserve LaTeX % comments untouched
    if (source[i] === '%' && (i === 0 || source[i - 1] !== '\\')) {
      const nl = source.indexOf('\n', i);
      if (nl === -1) {
        out += source.slice(i);
        break;
      }
      out += source.slice(i, nl + 1);
      i = nl + 1;
      continue;
    }

    // \begin{lstlisting}[...]/\begin{verbatim}...\end{...}
    if (source.startsWith('\\begin{', i)) {
      const m = source
        .slice(i)
        .match(/^\\begin\{(lstlisting|verbatim|Verbatim|minted)\}(?:\s*\[([^\]]*)\])?/);
      if (m) {
        const envName = m[1];
        const optStr = m[2] ?? '';
        const endToken = `\\end{${envName}}`;
        const bodyStart = i + m[0].length;
        const endIdx = source.indexOf(endToken, bodyStart);
        if (endIdx !== -1) {
          let code = source.slice(bodyStart, endIdx);
          if (code.startsWith('\n')) code = code.slice(1);
          if (code.endsWith('\n')) code = code.slice(0, -1);
          const langMatch = optStr.match(/language\s*=\s*([A-Za-z0-9+#_-]+)/i);
          const lang = langMatch ? langMatch[1].toLowerCase() : envName === 'lstlisting' ? 'latex' : '';
          const idx = verbatimBlocks.length;
          verbatimBlocks.push({ lang, code });
          out += `\n\n\\ebverbatimblock{${idx}}\n\n`;
          i = endIdx + endToken.length;
          continue;
        }
      }
    }

    // \lstinline[...]<delim>...<delim> (non-brace delimiter like |...|) or \verb*?<delim>...<delim>
    if (source.startsWith('\\lstinline', i) || source.startsWith('\\verb', i)) {
      const isLst = source.startsWith('\\lstinline', i);
      const baseLen = isLst ? 10 : 5;
      const afterBase = source[i + baseLen];
      if (!afterBase || !/[a-zA-Z@]/.test(afterBase)) {
        let cur = i + baseLen;
        if (!isLst && source[cur] === '*') cur += 1;
        if (isLst) {
          while (cur < len && (source[cur] === ' ' || source[cur] === '\t')) cur += 1;
          if (source[cur] === '[') {
            const closeBracket = source.indexOf(']', cur + 1);
            if (closeBracket !== -1) cur = closeBracket + 1;
          }
        }
        while (cur < len && (source[cur] === ' ' || source[cur] === '\t')) cur += 1;
        const delim = source[cur];
        if (delim && delim !== '{' && delim !== '\n') {
          const closeIdx = source.indexOf(delim, cur + 1);
          if (closeIdx !== -1 && !source.slice(cur + 1, closeIdx).includes('\n')) {
            const code = source.slice(cur + 1, closeIdx);
            const idx = verbatimInlines.length;
            verbatimInlines.push(code);
            out += `\\ebverbatiminline{${idx}}`;
            i = closeIdx + 1;
            continue;
          }
        }
      }
    }

    out += source[i++];
  }

  return { source: out, verbatimBlocks, verbatimInlines };
}

/**
 * Parse a LaTeX source string into a unified-latex AST.
 */
export function parseLatexAst(
  source: string,
  macros?: Map<string, MacroDefinition>,
): LatexRootNode {
  const normalized = escapePercentInUrlMacros(source.replace(/\r\n/g, '\n').replace(/\r/g, '\n'));
  const parser = createLatexParser(macros);
  return parser.parse(normalized) as LatexRootNode;
}

/**
 * Expand custom macros (e.g. from usual_abbr.tex) inside a LaTeX math string cleanly,
 * without touching \newcommand / \DeclareMathOperator declarations.
 */
export function expandMacrosInMathString(
  latex: string,
  macros: Map<string, MacroDefinition>,
): string {
  if (!macros || macros.size === 0) return latex;
  let result = latex;

  // Expand up to 3 passes to handle nested custom macros (e.g. \abs{\inner{v}{f_1}})
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;

    for (const [name, def] of macros) {
      const cmdToken = `\\${name}`;
      if (!result.includes(cmdToken)) continue;

      let out = '';
      let i = 0;
      while (i < result.length) {
        if (result[i] === '\\' && result.startsWith(cmdToken, i)) {
          const afterIdx = i + cmdToken.length;
          const nextCh = result[afterIdx];
          // Ensure exact macro name boundary (not prefix of longer macro)
          if (nextCh && /[a-zA-Z@]/.test(nextCh)) {
            out += result[i];
            i += 1;
            continue;
          }

          // Never expand inside \newcommand or \DeclareMathOperator
          const prevSlice = result.slice(Math.max(0, i - 25), i);
          if (/\\(?:re)?newcommand\*?\s*\{\s*$|\\DeclareMathOperator\*?\s*\{\s*$/.test(prevSlice)) {
            out += cmdToken;
            i = afterIdx;
            continue;
          }

          if (def.kind === 'mathoperator') {
            out += `\\operatorname{${def.body}}`;
            i = afterIdx;
            changed = true;
            continue;
          }

          if (def.numArgs === 0) {
            let body = stripEnsuremathWrapper(def.body);
            // If followed by a letter, keep a space if body ends with a macro
            if (/\\[a-zA-Z]+$/.test(body) && nextCh && /[a-zA-Z]/.test(nextCh)) {
              body += ' ';
            }
            out += body;
            i = afterIdx;
            changed = true;
            continue;
          }

          // Macro with arguments (#1, #2, ...)
          const args: string[] = [];
          let cursor = afterIdx;
          let ok = true;
          for (let a = 0; a < def.numArgs; a++) {
            while (cursor < result.length && /\s/.test(result[cursor])) cursor++;
            if (result[cursor] === '{') {
              let depth = 0;
              let end = -1;
              for (let k = cursor; k < result.length; k++) {
                if (result[k] === '\\') {
                  k += 1;
                  continue;
                }
                if (result[k] === '{') depth += 1;
                else if (result[k] === '}') {
                  depth -= 1;
                  if (depth === 0) {
                    end = k;
                    break;
                  }
                }
              }
              if (end < 0) {
                ok = false;
                break;
              }
              args.push(result.slice(cursor + 1, end));
              cursor = end + 1;
            } else if (cursor < result.length) {
              // Single token argument
              if (result[cursor] === '\\') {
                const m = result.slice(cursor).match(/^\\[a-zA-Z]+|^\\./);
                if (m) {
                  args.push(m[0]);
                  cursor += m[0].length;
                } else {
                  ok = false;
                  break;
                }
              } else {
                args.push(result[cursor]);
                cursor += 1;
              }
            } else {
              ok = false;
              break;
            }
          }

          if (ok && args.length === def.numArgs) {
            let expanded = stripEnsuremathWrapper(def.body);
            for (let a = 0; a < args.length; a++) {
              expanded = expanded.replace(new RegExp(`#${a + 1}`, 'g'), () => args[a]);
            }
            const afterChar = result[cursor];
            if (/\\[a-zA-Z]+$/.test(expanded) && afterChar && /[a-zA-Z]/.test(afterChar)) {
              expanded += ' ';
            }
            out += expanded;
            i = cursor;
            changed = true;
            continue;
          }
        }
        out += result[i];
        i += 1;
      }
      result = out;
    }

    if (!changed) break;
  }

  return result;
}

/**
 * Strip outer \ensuremath{...} wrapper when expanding inside math mode.
 */
export function stripEnsuremathWrapper(latex: string): string {
  const trimmed = latex.trim();
  if (!trimmed.startsWith('\\ensuremath{') || !trimmed.endsWith('}')) {
    return trimmed;
  }
  let depth = 0;
  for (let i = '\\ensuremath'.length; i < trimmed.length; i++) {
    if (trimmed[i] === '\\') {
      i += 1;
      continue;
    }
    if (trimmed[i] === '{') depth += 1;
    else if (trimmed[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return i === trimmed.length - 1
          ? trimmed.slice('\\ensuremath{'.length, -1)
          : trimmed;
      }
    }
  }
  return trimmed;
}

/**
 * Expand a custom macro AST node into a LaTeX string (for math or text-mode \ensuremath macros).
 */
export function expandMacroNodeToLatex(
  node: LatexAstNode,
  def: MacroDefinition,
  allMacros: Map<string, MacroDefinition>,
): string {
  if (def.kind === 'mathoperator') {
    return `\\operatorname{${def.body}}`;
  }
  let expanded = stripEnsuremathWrapper(def.body);
  if (def.numArgs > 0 && Array.isArray(node.args)) {
    const rawArgs = node.args.map((arg: any) => printRaw(arg.content ?? []));
    for (let i = 0; i < def.numArgs; i++) {
      const val = rawArgs[i] ?? '';
      expanded = expanded.replace(new RegExp(`#${i + 1}`, 'g'), () => val);
    }
  }
  return expandMacrosInMathString(expanded, allMacros);
}
