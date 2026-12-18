import fs from 'node:fs';
import path from 'node:path';
import type { BookPageRole } from '@eb/book-core';
import type {
  CustomTheoremDef,
  LatexProject,
  LatexProjectMeta,
  MacroDefinition,
  PagePlan,
} from '../types.js';

const BUILTIN_THEOREM_DEFS: CustomTheoremDef[] = [
  { envName: 'theorem', displayName: '定理', style: 'thmstyle', prefix: 'thm' },
  { envName: 'definition', displayName: '定义', style: 'defstyle', prefix: 'def' },
  { envName: 'lemma', displayName: '引理', style: 'thmstyle', prefix: 'lem' },
  { envName: 'proposition', displayName: '命题', style: 'prostyle', prefix: 'pro' },
  { envName: 'corollary', displayName: '推论', style: 'thmstyle', prefix: 'cor' },
  { envName: 'axiom', displayName: '公理', style: 'thmstyle', prefix: 'axi' },
  { envName: 'postulate', displayName: '公设', style: 'thmstyle', prefix: 'pos' },
  { envName: 'example', displayName: '例', style: 'prostyle', prefix: 'exa' },
];

/**
 * Strip LaTeX % comments (respecting escaped \%).
 */
export function stripLatexComments(source: string): string {
  return source
    .split(/\r?\n/)
    .map((line) => {
      let out = '';
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '%' && (i === 0 || line[i - 1] !== '\\')) {
          break;
        }
        out += line[i];
      }
      return out;
    })
    .join('\n');
}

/**
 * Read a balanced {...} group starting at `startIdx` (which points at '{').
 */
export function readBalancedBraces(
  text: string,
  startIdx: number,
): { content: string; endIdx: number } | null {
  if (text[startIdx] !== '{') return null;
  let depth = 0;
  for (let i = startIdx; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') {
      i += 1; // skip escaped char
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return { content: text.slice(startIdx + 1, i), endIdx: i + 1 };
      }
    }
  }
  return null;
}

/**
 * Parse \newcommand and \DeclareMathOperator definitions from a TeX source string.
 */
export function parseMacroDefinitions(tex: string): Map<string, MacroDefinition> {
  const clean = stripLatexComments(tex);
  const macros = new Map<string, MacroDefinition>();

  // \newcommand{\name}[n]{body} or \renewcommand{\name}[n]{body}
  const newcmdRe = /\\(?:re)?newcommand\*?\s*\{\s*\\([a-zA-Z@]+)\s*\}(?:\s*\[(\d+)\])?\s*/g;
  let match: RegExpExecArray | null;
  while ((match = newcmdRe.exec(clean)) !== null) {
    const name = match[1];
    const numArgs = match[2] ? Number(match[2]) : 0;
    let idx = match.index + match[0].length;
    while (idx < clean.length && /\s/.test(clean[idx])) idx++;
    const grp = readBalancedBraces(clean, idx);
    if (grp) {
      macros.set(name, {
        name,
        numArgs,
        body: grp.content.trim(),
        kind: 'newcommand',
      });
    }
  }

  // \DeclareMathOperator{\name}{body}
  const opRe = /\\DeclareMathOperator\*?\s*\{\s*\\([a-zA-Z@]+)\s*\}\s*/g;
  while ((match = opRe.exec(clean)) !== null) {
    const name = match[1];
    let idx = match.index + match[0].length;
    while (idx < clean.length && /\s/.test(clean[idx])) idx++;
    const grp = readBalancedBraces(clean, idx);
    if (grp) {
      macros.set(name, {
        name,
        numArgs: 0,
        body: grp.content.trim(),
        kind: 'mathoperator',
      });
    }
  }

  return macros;
}

/**
 * Parse \elegantnewtheorem{env}{name}{style}{prefix} declarations.
 */
export function parseCustomTheoremDefs(tex: string): Map<string, CustomTheoremDef> {
  const clean = stripLatexComments(tex);
  const map = new Map<string, CustomTheoremDef>();
  for (const d of BUILTIN_THEOREM_DEFS) {
    map.set(d.envName, d);
  }
  const re = /\\elegantnewtheorem\s*\{([^}]+)\}\s*\{([^}]+)\}\s*\{([^}]+)\}\s*(?:\{([^}]*)\})?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    const envName = m[1].trim();
    const displayName = m[2].trim();
    const style = m[3].trim();
    const prefix = (m[4] ?? envName).trim() || envName;
    map.set(envName, { envName, displayName, style, prefix });
  }
  return map;
}

function extractSimpleMacroArg(tex: string, macroName: string): string | undefined {
  const re = new RegExp(`\\\\${macroName}\\s*\\{`);
  const m = re.exec(tex);
  if (!m) return undefined;
  const grp = readBalancedBraces(tex, m.index + m[0].length - 1);
  return grp?.content.trim();
}

function cleanPlainTitle(raw: string): string {
  // Handle \texorpdfstring{a}{b} -> a (keep math readable in title)
  let s = raw.trim();
  const txRe = /\\texorpdfstring\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = txRe.exec(s)) !== null) {
    const g1 = readBalancedBraces(s, m.index + m[0].length - 1);
    if (!g1) break;
    let idx = g1.endIdx;
    while (idx < s.length && /\s/.test(s[idx])) idx++;
    const g2 = readBalancedBraces(s, idx);
    if (!g2) break;
    s = s.slice(0, m.index) + g1.content + s.slice(g2.endIdx);
    txRe.lastIndex = m.index + g1.content.length;
  }
  // Remove \index{...} inside chapter/section titles
  s = s.replace(/\\index(?:\[[^\]]*\])?\{[^{}]*\}/g, '');
  // Clean TeX/LaTeX/CTeX logos in headings and metadata
  s = s
    .replace(/\\LaTeX(?:\\\s+|\b)/g, 'LaTeX')
    .replace(/\\CTeX(?:\\\s+|\b)/g, 'CTeX')
    .replace(/\\TeX(?:\\\s+|\b)/g, 'TeX')
    .replace(/~/g, ' ');
  // Convert common math symbols in title to clean display form while keeping LaTeX math valid
  s = s.replace(/\\mathbf\{([A-Za-z0-9])\}/g, '\\mathbf{$1}');
  s = s.replace(/\\quad/g, ' ').replace(/\s+/g, ' ').trim();
  return s;
}

function slugifyFileStem(stem: string): string {
  return stem
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, '-')
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Inspect an included .tex file header to extract chapter/section title and page-level labels.
 */
function inspectTexPageHeader(
  source: string,
  relPath: string,
  matterSection: 'frontmatter' | 'mainmatter' | 'backmatter',
  currentChapter: number,
): {
  title: string;
  role: BookPageRole;
  chapter?: number;
  section?: string;
  label?: string;
  rawLabels: string[];
  nextChapter: number;
} {
  const clean = stripLatexComments(source);
  const baseName = path.basename(relPath, '.tex');
  const rawLabels: string[] = [];

  // Look for \chapter*{...}, \chapter{...}, \section*{...}, \section{...} near the top
  const headSlice = clean.slice(0, 1200);

  const findHeading = (cmd: 'chapter' | 'section') => {
    const re = new RegExp(`\\\\${cmd}(\\*?)\\s*\\{`);
    const m = re.exec(headSlice);
    if (!m) return null;
    const starred = m[1] === '*';
    const grp = readBalancedBraces(headSlice, m.index + m[0].length - 1);
    if (!grp) return null;
    // Check for immediate \label{...} right after heading
    const after = headSlice.slice(grp.endIdx, grp.endIdx + 120);
    const lblMatch = after.match(/^\s*(?:\\phantomsection\s*)?\\label\{([^}]+)\}/);
    return {
      starred,
      title: cleanPlainTitle(grp.content),
      label: lblMatch ? lblMatch[1].trim() : undefined,
    };
  };

  const chapHeading = findHeading('chapter');
  const secHeading = findHeading('section');

  // Exercises file?
  const exMatch = baseName.match(/^Exercises_(\d+)([A-Z]?)$/i);
  if (exMatch) {
    const chNum = Number(exMatch[1]);
    const secLetter = exMatch[2]?.toUpperCase() || '';
    const secCode = secLetter ? `${chNum}${secLetter}` : `${chNum}`;
    const title = secLetter ? `习题 ${secCode}` : `第 ${chNum} 章习题`;
    // Capture any top-of-file label (e.g. \label{4ref} in Exercises_4.tex)
    const topLabelMatch = headSlice.match(/\\addcontentsline\{toc\}\{subsection\}\{[^}]+\}\s*\\label\{([^}]+)\}/);
    if (topLabelMatch) rawLabels.push(topLabelMatch[1].trim());
    return {
      title,
      role: 'exercises',
      chapter: chNum,
      section: secLetter ? secCode : undefined,
      label: rawLabels[0],
      rawLabels,
      nextChapter: Math.max(currentChapter, chNum),
    };
  }

  // Frontmatter
  if (matterSection === 'frontmatter') {
    const title = chapHeading?.title ?? secHeading?.title ?? baseName;
    if (chapHeading?.label) rawLabels.push(chapHeading.label);
    return {
      title,
      role: 'frontmatter',
      label: rawLabels[0],
      rawLabels,
      nextChapter: currentChapter,
    };
  }

  // Backmatter or unnumbered chapter like photo_credits.tex
  if (matterSection === 'backmatter' || (chapHeading && chapHeading.starred)) {
    const title = chapHeading?.title ?? secHeading?.title ?? baseName;
    if (chapHeading?.label) rawLabels.push(chapHeading.label);
    return {
      title,
      role: 'backmatter',
      label: rawLabels[0],
      rawLabels,
      nextChapter: currentChapter,
    };
  }

  // Numbered chapter file
  if (chapHeading && !chapHeading.starred) {
    const chFromFile = baseName.match(/chapter(\d+)/i);
    const chNum = chFromFile ? Number(chFromFile[1]) : currentChapter + 1;
    if (chapHeading.label) rawLabels.push(chapHeading.label);
    return {
      title: chapHeading.title,
      role: 'chapter',
      chapter: chNum,
      label: rawLabels[0],
      rawLabels,
      nextChapter: chNum,
    };
  }

  // Section file (e.g. 1A.tex, 2B.tex)
  if (secHeading) {
    const secFromFile = baseName.match(/^(\d+)([A-Z])$/i);
    const chNum = secFromFile ? Number(secFromFile[1]) : currentChapter || undefined;
    const secCode = secFromFile ? `${secFromFile[1]}${secFromFile[2].toUpperCase()}` : undefined;
    if (secHeading.label) rawLabels.push(secHeading.label);
    return {
      title: secHeading.title,
      role: 'section',
      chapter: chNum,
      section: secCode,
      label: rawLabels[0],
      rawLabels,
      nextChapter: chNum ?? currentChapter,
    };
  }

  return {
    title: baseName,
    role: matterSection === 'mainmatter' ? 'section' : matterSection,
    chapter: currentChapter || undefined,
    rawLabels,
    nextChapter: currentChapter,
  };
}

function buildPageIdAndPath(
  relPath: string,
  role: BookPageRole,
  chapter?: number,
  section?: string,
): { pageId: string; outRelPath: string } {
  const stem = slugifyFileStem(path.basename(relPath, '.tex'));
  if (role === 'frontmatter') {
    const pageId = `frontmatter/${stem}`;
    return { pageId, outRelPath: `${pageId}.mdx` };
  }
  if (role === 'backmatter') {
    const pageId = `backmatter/${stem}`;
    return { pageId, outRelPath: `${pageId}.mdx` };
  }
  if (chapter !== undefined) {
    const chDir = `ch-${String(chapter).padStart(2, '0')}`;
    if (role === 'chapter') {
      const pageId = `${chDir}/index`;
      return { pageId, outRelPath: `${pageId}.mdx` };
    }
    if (role === 'exercises') {
      const exSlug = section ? `exercises-${section.toLowerCase()}` : `exercises-${chapter}`;
      const pageId = `${chDir}/${exSlug}`;
      return { pageId, outRelPath: `${pageId}.mdx` };
    }
    if (section) {
      const pageId = `${chDir}/${section.toLowerCase()}`;
      return { pageId, outRelPath: `${pageId}.mdx` };
    }
    const pageId = `${chDir}/${stem}`;
    return { pageId, outRelPath: `${pageId}.mdx` };
  }
  return { pageId: stem, outRelPath: `${stem}.mdx` };
}

/**
 * Find the master .tex file in a project directory.
 */
export function resolveMasterTexFile(srcDir: string, explicitMaster?: string): string {
  if (explicitMaster) {
    const candidate = path.isAbsolute(explicitMaster)
      ? explicitMaster
      : path.join(srcDir, explicitMaster);
    if (!fs.existsSync(candidate)) {
      throw new Error(`Master TeX file not found: ${candidate}`);
    }
    return candidate;
  }

  const entries = fs.readdirSync(srcDir).filter((f) => f.endsWith('.tex'));
  // Prefer file containing \documentclass and \begin{document}
  for (const name of entries) {
    if (/errata/i.test(name)) continue;
    const full = path.join(srcDir, name);
    const content = fs.readFileSync(full, 'utf8');
    if (content.includes('\\documentclass') && content.includes('\\begin{document}')) {
      return full;
    }
  }
  throw new Error(`Could not locate master .tex file with \\documentclass in ${srcDir}`);
}

/**
 * Load a multi-file LaTeX book project without destructive flattening.
 * Preserves exact original relative file paths, macro definitions, and document order.
 */
export function loadLatexProject(
  srcDir: string,
  options?: { masterFile?: string; chapters?: number[] },
): LatexProject {
  const rootDir = path.resolve(srcDir);
  const masterAbs = resolveMasterTexFile(rootDir, options?.masterFile);
  const masterRel = path.relative(rootDir, masterAbs).replace(/\\/g, '/');
  const rawMaster = fs.readFileSync(masterAbs, 'utf8');
  const cleanMaster = stripLatexComments(rawMaster);

  const docStartIdx = cleanMaster.indexOf('\\begin{document}');
  const preamble = docStartIdx >= 0 ? cleanMaster.slice(0, docStartIdx) : cleanMaster;
  const docBody = docStartIdx >= 0 ? cleanMaster.slice(docStartIdx) : cleanMaster;

  // 1. Metadata
  const rawTitle = extractSimpleMacroArg(preamble, 'title') ?? path.basename(masterAbs, '.tex');
  const rawSubtitle = extractSimpleMacroArg(preamble, 'subtitle');
  const title = cleanPlainTitle(rawTitle);
  const subtitle = rawSubtitle ? cleanPlainTitle(rawSubtitle) : undefined;
  const oriAuthor = extractSimpleMacroArg(preamble, 'oriauthor') ?? extractSimpleMacroArg(preamble, 'author');
  const transAuthor = extractSimpleMacroArg(preamble, 'transauthor');

  const authors = oriAuthor
    ? oriAuthor
        .split(/[,，、]|\\quad|\\&/)
        .map((s) => cleanPlainTitle(s))
        .filter(Boolean)
    : [];
  const translators = transAuthor
    ? transAuthor
        .split(/[,，、]|\\quad/)
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const links: Array<{ label: string; href: string }> = [];
  const urlAuthor = extractSimpleMacroArg(preamble, 'urlauthor');
  const urlTrans = extractSimpleMacroArg(preamble, 'urltrans');
  const urlTransTwo = extractSimpleMacroArg(preamble, 'urltranstwo');
  if (urlAuthor) links.push({ label: '原书主页', href: urlAuthor });
  if (urlTrans) links.push({ label: '译本主页 1', href: urlTrans });
  if (urlTransTwo) links.push({ label: '译本主页 2', href: urlTransTwo });

  const meta: LatexProjectMeta = { title, subtitle, authors, translators, links };

  // 2. Macros from preamble + any \input{...} inside preamble (e.g. usual_abbr.tex)
  const macros = parseMacroDefinitions(preamble);
  const preambleInputRe = /\\input\s*\{([^}]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = preambleInputRe.exec(preamble)) !== null) {
    let incRel = m[1].trim();
    if (!incRel.endsWith('.tex')) incRel += '.tex';
    const incAbs = path.resolve(rootDir, incRel);
    if (fs.existsSync(incAbs)) {
      const incMacros = parseMacroDefinitions(fs.readFileSync(incAbs, 'utf8'));
      for (const [k, v] of incMacros) {
        macros.set(k, v);
      }
    }
  }

  // 3. Custom theorem definitions
  const theoremDefs = parseCustomTheoremDefs(preamble);

  // 4. Discover \input{...} / \include{...} in exact document order + track \frontmatter / \mainmatter / \backmatter
  const tokenRe =
    /\\(frontmatter|mainmatter|backmatter)\b|\\(?:input|include)\s*\{([^}]+)\}|\\index(?:\[([^\]]*)\])?\s*\{/g;
  let matterSection: 'frontmatter' | 'mainmatter' | 'backmatter' = 'mainmatter';
  let currentChapter = 0;
  let orderCounter = 0;
  const pages: PagePlan[] = [];
  const masterIndexRaw: string[] = [];

  while ((m = tokenRe.exec(docBody)) !== null) {
    if (m[1]) {
      matterSection = m[1] as 'frontmatter' | 'mainmatter' | 'backmatter';
      continue;
    }
    if (m[2]) {
      let incRel = m[2].trim().replace(/\\/g, '/');
      if (!incRel.endsWith('.tex')) incRel += '.tex';
      const incAbs = path.resolve(rootDir, incRel);
      if (!fs.existsSync(incAbs)) {
        continue;
      }
      const texContent = fs.readFileSync(incAbs, 'utf8');
      const info = inspectTexPageHeader(texContent, incRel, matterSection, currentChapter);
      currentChapter = info.nextChapter;

      // Filter by chapters if requested
      if (options?.chapters && options.chapters.length > 0) {
        if (info.chapter === undefined || !options.chapters.includes(info.chapter)) {
          continue;
        }
      }

      orderCounter += 1;
      const { pageId, outRelPath } = buildPageIdAndPath(
        incRel,
        info.role,
        info.chapter,
        info.section,
      );

      pages.push({
        pageId,
        outRelPath,
        sourceFile: incRel,
        sourceAbsPath: incAbs,
        role: info.role,
        chapter: info.chapter,
        section: info.section,
        order: orderCounter,
        title: info.title,
        label: info.label,
        rawLabels: info.rawLabels,
      });
      continue;
    }
    // Top-level \index{...} in master .tex
    const braceStart = m.index + m[0].length - 1;
    const grp = readBalancedBraces(docBody, braceStart);
    if (grp) {
      masterIndexRaw.push(grp.content);
      tokenRe.lastIndex = grp.endIdx;
    }
  }

  // 5. Fallback for single-file LaTeX books (inline \chapter / \appendix inside master .tex)
  if (pages.length === 0) {
    // Use rawMaster (preserving % comments inside lstlisting blocks!) and ignore commented lines manually
    const rawDocStart = rawMaster.indexOf('\\begin{document}');
    const rawDocBody = rawDocStart >= 0 ? rawMaster.slice(rawDocStart) : rawMaster;
    const endDocIdx = rawDocBody.lastIndexOf('\\end{document}');
    const bodyInner = rawDocBody
      .slice('\\begin{document}'.length, endDocIdx >= 0 ? endDocIdx : rawDocBody.length);

    // Collect verbatim ranges (\begin{lstlisting}...\end{lstlisting}, verbatim, minted) so we never split on code samples!
    const verbatimRanges: Array<[number, number]> = [];
    const verbEnvRe = /\\begin\{(lstlisting|verbatim|Verbatim|minted)\}[\s\S]*?\\end\{\1\}/g;
    let vm: RegExpExecArray | null;
    while ((vm = verbEnvRe.exec(bodyInner)) !== null) {
      verbatimRanges.push([vm.index, vm.index + vm[0].length]);
    }
    const isInsideVerbatim = (pos: number) =>
      verbatimRanges.some(([s, e]) => pos >= s && pos < e);
    const isLineCommented = (pos: number) => {
      const lineStart = bodyInner.lastIndexOf('\n', pos - 1) + 1;
      const prefix = bodyInner.slice(lineStart, pos);
      for (let k = 0; k < prefix.length; k++) {
        if (prefix[k] === '%' && (k === 0 || prefix[k - 1] !== '\\')) return true;
      }
      return false;
    };

    const splitRe = /\\(frontmatter|mainmatter|backmatter|appendix)\b|\\chapter(\*?)\s*(?:\[[^\]]*\]\s*)?\{/g;
    let curMatter: 'frontmatter' | 'mainmatter' | 'backmatter' = 'mainmatter';
    let inAppendix = false;
    const chapterMarkers: Array<{
      start: number;
      starred: boolean;
      title: string;
      label?: string;
      matter: 'frontmatter' | 'mainmatter' | 'backmatter';
      inAppendix: boolean;
    }> = [];

    let sm: RegExpExecArray | null;
    while ((sm = splitRe.exec(bodyInner)) !== null) {
      if (isInsideVerbatim(sm.index) || isLineCommented(sm.index)) continue;
      if (sm[1]) {
        if (sm[1] === 'appendix') {
          inAppendix = true;
          curMatter = 'backmatter';
        } else {
          curMatter = sm[1] as 'frontmatter' | 'mainmatter' | 'backmatter';
        }
        continue;
      }
      const starred = sm[2] === '*';
      const braceIdx = sm.index + sm[0].length - 1;
      const grp = readBalancedBraces(bodyInner, braceIdx);
      if (!grp) continue;
      const after = bodyInner.slice(grp.endIdx, grp.endIdx + 120);
      const lblMatch = after.match(/^\s*(?:\\phantomsection\s*)?\\label\{([^}]+)\}/);
      chapterMarkers.push({
        start: sm.index,
        starred,
        title: cleanPlainTitle(grp.content),
        label: lblMatch ? lblMatch[1].trim() : undefined,
        matter: curMatter,
        inAppendix,
      });
    }

    let chapNum = 0;
    let appendixIdx = 0;
    for (let i = 0; i < chapterMarkers.length; i++) {
      const mk = chapterMarkers[i];
      const nextStart = i + 1 < chapterMarkers.length ? chapterMarkers[i + 1].start : bodyInner.length;
      const sliceTex = bodyInner.slice(mk.start, nextStart).trim();

      let role: BookPageRole;
      let chapter: number | undefined;
      let pageId: string;
      let titleText = mk.title;

      if (mk.inAppendix) {
        appendixIdx += 1;
        const appLetter = String.fromCharCode(64 + appendixIdx);
        role = 'backmatter';
        pageId = `backmatter/appendix-${appLetter.toLowerCase()}`;
        titleText = `附录 ${appLetter} · ${mk.title}`;
      } else if (mk.matter === 'frontmatter') {
        role = 'frontmatter';
        pageId = `frontmatter/front-${i + 1}`;
      } else if (mk.matter === 'backmatter' || mk.starred) {
        role = 'backmatter';
        pageId = `backmatter/back-${i + 1}`;
      } else {
        chapNum += 1;
        role = 'chapter';
        chapter = chapNum;
        pageId = `ch-${String(chapNum).padStart(2, '0')}/index`;
      }

      if (options?.chapters && options.chapters.length > 0) {
        if (chapter === undefined || !options.chapters.includes(chapter)) continue;
      }

      orderCounter += 1;
      pages.push({
        pageId,
        outRelPath: `${pageId}.mdx`,
        sourceFile: `${masterRel}#${pageId}`,
        sourceAbsPath: masterAbs,
        inlineSource: sliceTex,
        role,
        chapter,
        order: orderCounter,
        title: titleText,
        label: mk.label,
        rawLabels: mk.label ? [mk.label] : [],
      });
    }
  }

  return {
    rootDir,
    masterFile: masterRel,
    meta,
    macros,
    theoremDefs,
    pages,
    masterIndexRaw,
  };
}
