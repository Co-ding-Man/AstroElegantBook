import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadBookSemanticBundle } from '@eb/book-core';

export interface ImportLockPageEntry {
  sourceFile: string;
  outRelPath: string;
  sourceSha256: string;
  mdxSha256: string;
}

export interface ImportLockFile {
  version: 1;
  bookId: string;
  profile: string;
  masterFile: string;
  masterSha256: string;
  usualAbbrSha256?: string;
  pages: Record<string, ImportLockPageEntry>;
}

export interface PageParityDetail {
  pageId: string;
  sourceFile: string;
  route: string;
  cjkSourceCount: number;
  cjkHtmlCount: number;
  cjkMatchedCount: number;
  cjkRecall: number;
  missingCjkSnippets: string[];
  mathSourceCount: number;
  mathHtmlCount: number;
  katexErrors: number;
  refSourceCount: number;
  refHtmlCount: number;
  footnoteSourceCount: number;
  footnoteHtmlCount: number;
  commentboxSourceCount: number;
  commentboxHtmlCount: number;
  issues: string[];
}

export interface ParityVerifyOptions {
  srcDir: string;
  bookDir: string;
  distDir: string;
  bookId?: string;
  auxFile?: string;
  /** Minimum CJK recall (0..1) per page before flagging a warning/issue. Default 0.998. */
  minCjkRecall?: number;
  /** Print verbose per-page issues. */
  verbose?: boolean;
}

export interface ParityVerifyReport {
  bookId: string;
  pagesChecked: number;
  lockStatus: {
    hasLock: boolean;
    staleSources: string[];
    tamperedMdx: string[];
  };
  cjkSummary: {
    totalSourceChars: number;
    totalHtmlChars: number;
    totalMatchedChars: number;
    overallRecall: number;
    pagesWithMissingSnippets: number;
  };
  mathSummary: {
    totalSourceMath: number;
    totalHtmlMath: number;
    katexErrors: number;
    pagesWithMathDrop: number;
  };
  structureSummary: {
    totalSourceRefs: number;
    totalHtmlRefs: number;
    missingRefs: number;
    brokenAnchors: number;
    brokenRoutes: number;
    missingImages: number;
    totalSourceFootnotes: number;
    totalHtmlFootnotes: number;
    totalSourceCommentboxes: number;
    totalHtmlCommentboxes: number;
  };
  auxSummary?: {
    totalAuxLabels: number;
    matched: number;
    mismatched: Array<{ key: string; auxNumber: string; webNumber?: string }>;
  };
  pageDetails: PageParityDetail[];
  passed: boolean;
}

export function sha256Text(text: string): string {
  return crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

// ============================================================================
// Independent Source .tex Oracle (does NOT reuse latex-importer pipeline!)
// ============================================================================

function stripLatexComments(tex: string): string {
  return tex
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      let out = '';
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '%' && (i === 0 || line[i - 1] !== '\\' || (i >= 2 && line[i - 2] === '\\'))) {
          break;
        }
        out += line[i];
      }
      return out;
    })
    .join('\n');
}

/**
 * Consume one balanced `{...}` or `[...]` group starting at `start` (skipping leading spaces).
 * Returns index immediately after closing delimiter, or `start` if not found.
 */
function skipBalanced(str: string, start: number, open: string, close: string): { end: number; inner: string } | null {
  let i = start;
  while (i < str.length && (str[i] === ' ' || str[i] === '\t' || str[i] === '\n')) i++;
  if (i >= str.length || str[i] !== open) return null;
  let depth = 0;
  const contentStart = i + 1;
  for (; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) {
        return { end: i + 1, inner: str.slice(contentStart, i) };
      }
    }
  }
  return null;
}

/**
 * Independently strip non-visible LaTeX metadata commands (labels, refs, index entries,
 * TOC directives, layout arguments, TikZ coordinates, URLs) to extract the visible text
 * stream from a raw `.tex` file.
 */
function extractVisibleLatexText(rawTex: string, footnotesBuf?: string[]): string {
  const isTopLevel = footnotesBuf === undefined;
  const fnList = footnotesBuf ?? [];
  let s = stripLatexComments(rawTex);
  // Paper-only page references (`第 \pageref{...} 页`) are intentionally rewritten to web `<Ref variant="title" />`
  s = s.replace(/第\s*\\pageref\{[^}]+\}\s*页/g, '');

  // Strip commands whose arguments should NOT appear in visible prose
  const DROP_1_ARG = new Set([
    'label',
    'ref',
    'eqref',
    'pageref',
    'vspace',
    'hspace',
    'includegraphics',
    'color',
    'url',
    'mailto',
    'addtocontents',
    'setstretch',
    'pagestyle',
    'thispagestyle',
    'pagenumbering',
    'cite',
    'nocite',
    'bibliographystyle',
    'bibliography',
    'documentclass',
    'usepackage',
    'input',
    'include',
    'idxlayout',
  ]);

  const DROP_2_ARG = new Set(['markboth', 'definecolor', 'colorlet', 'setlength', 'addtolength', 'setcounter']);
  const DROP_3_ARG = new Set(['addcontentsline']);

  // Keep 1st arg, drop 2nd arg: \texorpdfstring{visible}{pdf}
  // Keep 2nd arg, drop 1st arg: \href{url}{visible}, \textcolor{col}{visible}, \parbox[pos]{w}{visible}
  let out = '';
  let i = 0;

  while (i < s.length) {
    if (s[i] !== '\\') {
      out += s[i++];
      continue;
    }

    // Read macro name
    let j = i + 1;
    if (j < s.length && /[a-zA-Z@]/.test(s[j])) {
      while (j < s.length && /[a-zA-Z@*]/.test(s[j])) j++;
    } else {
      // Escaped char like \%, \_, \,
      out += s.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    const cmd = s.slice(i + 1, j);
    const cmdBase = cmd.replace(/\*$/, '');

    // \index[opt]{...}
    if (cmdBase === 'index') {
      let cur = j;
      const opt = skipBalanced(s, cur, '[', ']');
      if (opt) cur = opt.end;
      const arg = skipBalanced(s, cur, '{', '}');
      i = arg ? arg.end : cur;
      continue;
    }

    if (cmdBase === 'footnote' || cmdBase === 'footnotetext') {
      const a = skipBalanced(s, j, '{', '}');
      if (a) {
        fnList.push(extractVisibleLatexText(a.inner, fnList));
        i = a.end;
        continue;
      }
    }

    if (cmdBase === 'texorpdfstring') {
      const a1 = skipBalanced(s, j, '{', '}');
      if (a1) {
        const a2 = skipBalanced(s, a1.end, '{', '}');
        out += extractVisibleLatexText(a1.inner, fnList);
        i = a2 ? a2.end : a1.end;
        continue;
      }
    }

    if (cmdBase === 'href' || cmdBase === 'textcolor' || cmdBase === 'parbox' || cmdBase === 'rotatebox' || cmdBase === 'raisebox') {
      let cur = j;
      const opt = skipBalanced(s, cur, '[', ']');
      if (opt) cur = opt.end;
      const a1 = skipBalanced(s, cur, '{', '}');
      if (a1) {
        const a2 = skipBalanced(s, a1.end, '{', '}');
        if (a2) {
          out += extractVisibleLatexText(a2.inner, fnList);
          i = a2.end;
          continue;
        }
      }
    }

    if (cmdBase === 'begin' || cmdBase === 'end') {
      const envArg = skipBalanced(s, j, '{', '}');
      if (envArg) {
        let cur = envArg.end;
        const envName = envArg.inner.trim();
        // Skip optional layout args on lists/figures/tables/minipages
        if (cmdBase === 'begin') {
          if (envName === 'itemize' || envName === 'enumerate' || envName === 'figure' || envName === 'table' || envName === 'table*' || envName === 'figure*') {
            const opt = skipBalanced(s, cur, '[', ']');
            if (opt) cur = opt.end;
          } else if (envName === 'wrapfigure') {
            const a1 = skipBalanced(s, cur, '{', '}');
            if (a1) {
              const a2 = skipBalanced(s, a1.end, '{', '}');
              if (a2) cur = a2.end;
            }
          } else if (envName === 'minipage') {
            const opt = skipBalanced(s, cur, '[', ']');
            if (opt) cur = opt.end;
            const w = skipBalanced(s, cur, '{', '}');
            if (w) cur = w.end;
          } else if (envName === 'tabular' || envName === 'tabular*') {
            const a1 = skipBalanced(s, cur, '{', '}');
            if (a1) {
              cur = a1.end;
              if (envName === 'tabular*') {
                const a2 = skipBalanced(s, cur, '{', '}');
                if (a2) cur = a2.end;
              }
            }
          } else if (envName === 'tcolorbox') {
            const opt = skipBalanced(s, cur, '[', ']');
            if (opt) cur = opt.end;
          } else if (envName === 'artworkfigure') {
            // \begin{artworkfigure}{img}{credit} -> credit is Latin artist name, caption is inside body
            const a1 = skipBalanced(s, cur, '{', '}');
            if (a1) {
              const a2 = skipBalanced(s, a1.end, '{', '}');
              cur = a2 ? a2.end : a1.end;
            }
          } else if (envName === 'tikzpicture') {
            // Keep only Chinese text inside tikzpicture (captions/parboxes); strip raw tikz node options below
          }
        }
        i = cur;
        continue;
      }
    }

    if (DROP_3_ARG.has(cmdBase)) {
      let cur = j;
      for (let k = 0; k < 3; k++) {
        const a = skipBalanced(s, cur, '{', '}');
        if (a) cur = a.end;
      }
      i = cur;
      continue;
    }

    if (DROP_2_ARG.has(cmdBase)) {
      let cur = j;
      for (let k = 0; k < 2; k++) {
        const a = skipBalanced(s, cur, '{', '}');
        if (a) cur = a.end;
      }
      i = cur;
      continue;
    }

    if (DROP_1_ARG.has(cmdBase)) {
      let cur = j;
      const opt = skipBalanced(s, cur, '[', ']');
      if (opt) cur = opt.end;
      const a = skipBalanced(s, cur, '{', '}');
      i = a ? a.end : cur;
      continue;
    }

    // For all other macros (like \textbf, \section, \commentbox, \text),
    // simply drop the macro token itself and keep its argument content!
    i = j;
  }

  return isTopLevel && fnList.length > 0 ? `${out}\n${fnList.join('\n')}` : out;
}

function extractCjkStream(text: string): string {
  const matches = text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g);
  return matches ? matches.join('') : '';
}

/**
 * Independently count math blocks in raw `.tex` (excluding comments, `\index`, `\addcontentsline`,
 * and 2nd arg of `\texorpdfstring`).
 */
function countSourceMathBlocks(rawTex: string): number {
  const s = stripLatexComments(rawTex);
  let count = 0;
  let i = 0;

  while (i < s.length) {
    // Skip \index[...]{...}, \addcontentsline{...}{...}{...}
    if (s[i] === '\\') {
      const m = s.slice(i + 1).match(/^([a-zA-Z@]+\*?)/);
      if (m) {
        const cmd = m[1];
        const after = i + 1 + cmd.length;
        if (cmd === 'index') {
          let cur = after;
          const opt = skipBalanced(s, cur, '[', ']');
          if (opt) cur = opt.end;
          const a = skipBalanced(s, cur, '{', '}');
          i = a ? a.end : cur;
          continue;
        }
        if (cmd === 'addcontentsline') {
          let cur = after;
          for (let k = 0; k < 3; k++) {
            const a = skipBalanced(s, cur, '{', '}');
            if (a) cur = a.end;
          }
          i = cur;
          continue;
        }
        if (cmd === 'texorpdfstring') {
          const a1 = skipBalanced(s, after, '{', '}');
          if (a1) {
            count += countSourceMathBlocks(a1.inner);
            const a2 = skipBalanced(s, a1.end, '{', '}');
            i = a2 ? a2.end : a1.end;
            continue;
          }
        }
        if (cmd === 'ensuremath') {
          const a = skipBalanced(s, after, '{', '}');
          if (a) {
            count += 1;
            i = a.end;
            continue;
          }
        }
        if (cmd === 'begin') {
          const envArg = skipBalanced(s, after, '{', '}');
          if (envArg) {
            const env = envArg.inner.trim();
            if (['equation', 'equation*', 'align', 'align*', 'gather', 'gather*', 'multline', 'multline*'].includes(env)) {
              const endTag = `\\end{${env}}`;
              const endIdx = s.indexOf(endTag, envArg.end);
              if (endIdx >= 0) {
                if (env === 'align') {
                  // Numbered align may split into multiple equations (count non-empty lines or 1)
                  const body = s.slice(envArg.end, endIdx);
                  const numberedLabels = (body.match(/\\label\{/g) ?? []).length;
                  count += Math.max(1, numberedLabels);
                } else {
                  count += 1;
                }
                i = endIdx + endTag.length;
                continue;
              }
            }
          }
        }
      }
      // \[ ... \] or \( ... \)
      if (s[i + 1] === '[') {
        const endIdx = s.indexOf('\\]', i + 2);
        if (endIdx >= 0) {
          if (s.slice(i + 2, endIdx).trim().length > 0) count += 1;
          i = endIdx + 2;
          continue;
        }
      }
      if (s[i + 1] === '(') {
        const endIdx = s.indexOf('\\)', i + 2);
        if (endIdx >= 0) {
          if (s.slice(i + 2, endIdx).trim().length > 0) count += 1;
          i = endIdx + 2;
          continue;
        }
      }
      i += 2;
      continue;
    }

    if (s[i] === '$') {
      if (s[i + 1] === '$') {
        const endIdx = s.indexOf('$$', i + 2);
        if (endIdx >= 0) {
          count += 1;
          i = endIdx + 2;
          continue;
        }
      } else {
        let j = i + 1;
        while (j < s.length) {
          if (s[j] === '\\') {
            j += 2;
            continue;
          }
          if (s[j] === '$') break;
          j++;
        }
        if (j < s.length) {
          count += 1;
          i = j + 1;
          continue;
        }
      }
    }

    i++;
  }

  return count;
}

// ============================================================================
// Independent Final dist/ HTML Oracle
// ============================================================================

function extractArticleHtml(fullHtml: string): string {
  const m = fullHtml.match(/<article class="eb-paper">([\s\S]*?)<\/article>/);
  if (!m) return '';
  let article = m[1];
  // Remove pagination nav & eyebrow & boilerplate headings (not in source .tex)
  article = article.replace(/<nav class="eb-pagination"[\s\S]*?<\/nav>/g, '');
  article = article.replace(/<p class="eb-article-eyebrow">[\s\S]*?<\/p>/g, '');
  article = article.replace(/<h2 class="eb-footnotes__heading">[\s\S]*?<\/h2>/g, '');
  article = article.replace(/<h2 class="eb-problemset__heading">[\s\S]*?<\/h2>/g, '');
  return article;
}

function extractVisibleHtmlCjk(articleHtml: string): string {
  let clean = articleHtml;
  // Remove KaTeX MathML duplicate branch (keep katex-html visible branch)
  clean = clean.replace(/<span class="katex-mathml">[\s\S]*?<\/span>/g, '');
  // Remove auto-generated environment kind badges ("定义 1.1", "定理 1.3", "证明", "注", "提示")
  clean = clean.replace(/<span class="eb-env__badge">[\s\S]*?<\/span>/g, '');
  // Remove script/style blocks
  clean = clean.replace(/<script[\s\S]*?<\/script>/g, '');
  clean = clean.replace(/<style[\s\S]*?<\/style>/g, '');
  // Strip tags
  clean = clean.replace(/<[^>]+>/g, '');
  return extractCjkStream(clean);
}

/**
 * Fast greedy windowed alignment between Source CJK stream and HTML CJK stream.
 * Computes exact recall and collects contiguous missing snippets (>= 3 chars) from Source!
 */
function alignCjkStreams(
  srcCjk: string,
  htmlCjk: string,
): { matched: number; missingSnippets: string[] } {
  let i = 0;
  let j = 0;
  let matched = 0;
  const missingRuns: string[] = [];
  let currentMissing = '';
  const LOOKAHEAD = 180;

  while (i < srcCjk.length && j < htmlCjk.length) {
    if (srcCjk[i] === htmlCjk[j]) {
      if (currentMissing.length >= 3) missingRuns.push(currentMissing);
      currentMissing = '';
      matched++;
      i++;
      j++;
      continue;
    }

    // Try matching a 4-char anchor (or 2-char near end) ahead in htmlCjk or srcCjk
    const anchorLen = Math.min(4, srcCjk.length - i, htmlCjk.length - j);
    const srcAnchor = srcCjk.slice(i, i + anchorLen);
    const htmlPos = htmlCjk.indexOf(srcAnchor, j);

    if (htmlPos !== -1 && htmlPos - j <= LOOKAHEAD) {
      // Extra characters in HTML (e.g. rendered label prefix) -> advance HTML pointer
      j = htmlPos;
      continue;
    }

    // Look ahead in srcCjk to find where it realigns with htmlCjk[j..]
    const htmlAnchor = htmlCjk.slice(j, j + anchorLen);
    const srcPos = srcCjk.indexOf(htmlAnchor, i);
    if (srcPos !== -1 && srcPos - i <= LOOKAHEAD) {
      currentMissing += srcCjk.slice(i, srcPos);
      i = srcPos;
      continue;
    }

    // Single char mismatch: record source char as missing and advance i (and try j if close)
    currentMissing += srcCjk[i];
    i++;
  }

  if (i < srcCjk.length) {
    currentMissing += srcCjk.slice(i);
  }
  if (currentMissing.length >= 3) {
    missingRuns.push(currentMissing);
  }

  return { matched, missingSnippets: missingRuns };
}

// ============================================================================
// Optional .aux Ground-Truth Parser
// ============================================================================

function parseAuxLabels(auxPath: string): Map<string, string> {
  const map = new Map<string, string>();
  const text = fs.readFileSync(auxPath, 'utf8');
  const marker = '\\newlabel';
  let pos = 0;
  while ((pos = text.indexOf(marker, pos)) !== -1) {
    const afterCmd = pos + marker.length;
    const keyGroup = skipBalanced(text, afterCmd, '{', '}');
    if (!keyGroup) {
      pos = afterCmd;
      continue;
    }
    const payloadGroup = skipBalanced(text, keyGroup.end, '{', '}');
    if (!payloadGroup) {
      pos = keyGroup.end;
      continue;
    }
    const numGroup = skipBalanced(payloadGroup.inner, 0, '{', '}');
    let num = (numGroup ? numGroup.inner : '').trim();
    // Unwrap nested grouping braces emitted by enumitem (e.g. `{{8}}` -> `8`)
    while (num.startsWith('{') && num.endsWith('}')) {
      const inner = skipBalanced(num, 0, '{', '}');
      if (inner && inner.end === num.length) {
        num = inner.inner.trim();
      } else {
        break;
      }
    }
    const key = keyGroup.inner.trim();
    if (key && num && !key.endsWith('@cref')) {
      map.set(key, num);
    }
    pos = payloadGroup.end;
  }
  return map;
}

// ============================================================================
// Main Verifier
// ============================================================================

export function verifyBookParity(options: ParityVerifyOptions): ParityVerifyReport {
  const srcDir = path.resolve(options.srcDir);
  const bookDir = path.resolve(options.bookDir);
  const distDir = path.resolve(options.distDir);
  const bookId = options.bookId ?? path.basename(bookDir);
  const minCjkRecall = options.minCjkRecall ?? 0.998;

  // 1. Check import-lock.json
  const lockPath = path.join(bookDir, 'import-lock.json');
  const staleSources: string[] = [];
  const tamperedMdx: string[] = [];
  let hasLock = false;
  const sources = new Map<string, string>();

  if (fs.existsSync(lockPath)) {
    hasLock = true;
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8')) as ImportLockFile;

    const masterAbs = path.join(srcDir, lock.masterFile);
    if (fs.existsSync(masterAbs) && sha256Text(fs.readFileSync(masterAbs, 'utf8')) !== lock.masterSha256) {
      staleSources.push(lock.masterFile);
    }
    const abbrAbs = path.join(srcDir, 'usual_abbr.tex');
    if (lock.usualAbbrSha256 && fs.existsSync(abbrAbs) && sha256Text(fs.readFileSync(abbrAbs, 'utf8')) !== lock.usualAbbrSha256) {
      staleSources.push('usual_abbr.tex');
    }

    for (const [pageId, entry] of Object.entries(lock.pages)) {
      sources.set(pageId, entry.sourceFile);
      const srcAbs = path.join(srcDir, entry.sourceFile);
      if (!fs.existsSync(srcAbs) || sha256Text(fs.readFileSync(srcAbs, 'utf8')) !== entry.sourceSha256) {
        staleSources.push(entry.sourceFile);
      }
      const mdxAbs = path.join(bookDir, entry.outRelPath);
      if (!fs.existsSync(mdxAbs) || sha256Text(fs.readFileSync(mdxAbs, 'utf8')) !== entry.mdxSha256) {
        tamperedMdx.push(entry.outRelPath);
      }
    }
  }

  // 2. Load book semantic bundle
  const bundle = loadBookSemanticBundle(path.dirname(bookDir), bookId, { forceReload: true });

  // 3. Collect all HTML routes & DOM IDs across dist/ for full-site link/anchor check
  const routeIds = new Map<string, Set<string>>();
  const walkHtml = (dir: string): string[] => {
    if (!fs.existsSync(dir)) return [];
    const out: string[] = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) out.push(...walkHtml(full));
      else if (e.isFile() && e.name.endsWith('.html')) out.push(full);
    }
    return out;
  };

  const allHtmlFiles = walkHtml(distDir);
  for (const f of allHtmlFiles) {
    const rel = '/' + path.relative(distDir, f).replace(/\\/g, '/');
    const route = rel.replace(/\/index\.html$/, '/');
    const text = fs.readFileSync(f, 'utf8');
    const ids = new Set<string>();
    for (const m of text.matchAll(/\bid="([^"]+)"/g)) ids.add(m[1]);
    routeIds.set(route, ids);
  }

  // 4. Per-page parity audit
  const pageDetails: PageParityDetail[] = [];
  let totalSourceChars = 0;
  let totalHtmlChars = 0;
  let totalMatchedChars = 0;
  let pagesWithMissingSnippets = 0;

  let totalSourceMath = 0;
  let totalHtmlMath = 0;
  let totalKatexErrors = 0;
  let pagesWithMathDrop = 0;

  let totalSourceRefs = 0;
  let totalHtmlRefs = 0;
  let missingRefs = 0;
  let brokenAnchors = 0;
  let brokenRoutes = 0;
  let missingImages = 0;
  let totalSourceFootnotes = 0;
  let totalHtmlFootnotes = 0;
  let totalSourceCommentboxes = 0;
  let totalHtmlCommentboxes = 0;

  for (const page of bundle.manifest.pages) {
    const sourceFile = sources.get(page.pageId) ?? page.sourceFile;
    if (!sourceFile) throw Error('Missing import source for ' + page.pageId + '. Check import-lock.json');
    const srcAbs = path.join(srcDir, sourceFile);
    if (!fs.existsSync(srcAbs)) continue;

    const route = page.route;
    const htmlRel = route.replace(/^\//, '') + 'index.html';
    const htmlAbs = path.join(distDir, htmlRel);
    const issues: string[] = [];

    if (!fs.existsSync(htmlAbs)) {
      issues.push(`Missing built HTML file: ${htmlRel}`);
      brokenRoutes++;
      pageDetails.push({
        pageId: page.pageId,
        sourceFile,
        route,
        cjkSourceCount: 0,
        cjkHtmlCount: 0,
        cjkMatchedCount: 0,
        cjkRecall: 0,
        missingCjkSnippets: [],
        mathSourceCount: 0,
        mathHtmlCount: 0,
        katexErrors: 0,
        refSourceCount: 0,
        refHtmlCount: 0,
        footnoteSourceCount: 0,
        footnoteHtmlCount: 0,
        commentboxSourceCount: 0,
        commentboxHtmlCount: 0,
        issues,
      });
      continue;
    }

    const rawTex = fs.readFileSync(srcAbs, 'utf8');
    const cleanTex = stripLatexComments(rawTex);
    const fullHtml = fs.readFileSync(htmlAbs, 'utf8');
    const articleHtml = extractArticleHtml(fullHtml);

    // A. CJK parity
    const srcVisible = extractVisibleLatexText(rawTex);
    const srcCjk = extractCjkStream(srcVisible);
    const htmlCjk = extractVisibleHtmlCjk(articleHtml);
    const { matched, missingSnippets } = alignCjkStreams(srcCjk, htmlCjk);
    const recall = srcCjk.length > 0 ? matched / srcCjk.length : 1;

    totalSourceChars += srcCjk.length;
    totalHtmlChars += htmlCjk.length;
    totalMatchedChars += matched;
    if (missingSnippets.length > 0) {
      pagesWithMissingSnippets++;
      if (recall < minCjkRecall) {
        issues.push(
          `CJK recall ${(recall * 100).toFixed(2)}% (< ${(minCjkRecall * 100).toFixed(1)}%), missing snippets: ${missingSnippets
            .slice(0, 3)
            .map((s) => `"${s.slice(0, 24)}"`)
            .join(', ')}`,
        );
      }
    }

    // B. Math parity (via KaTeX <annotation encoding="application/x-tex">)
    const mathSrc = countSourceMathBlocks(rawTex);
    const mathHtml = (articleHtml.match(/<annotation encoding="application\/x-tex">/g) ?? []).length;
    const katexErrors = (articleHtml.match(/class="katex-error"/g) ?? []).length;
    totalSourceMath += mathSrc;
    totalHtmlMath += mathHtml;
    totalKatexErrors += katexErrors;
    if (katexErrors > 0) issues.push(`${katexErrors} KaTeX render errors`);
    if (mathHtml < mathSrc) {
      pagesWithMathDrop++;
      issues.push(`Math count drop: source=${mathSrc}, html=${mathHtml}`);
    }

    // C. Structural element conservation
    const refSrc = (cleanTex.match(/\\(?:eq)?ref\{/g) ?? []).length;
    const refHtml = (articleHtml.match(/class="eb-ref"/g) ?? []).length;
    const refMiss = (articleHtml.match(/class="eb-ref-missing"/g) ?? []).length;
    totalSourceRefs += refSrc;
    totalHtmlRefs += refHtml;
    missingRefs += refMiss;
    if (refMiss > 0) issues.push(`${refMiss} unresolved <Ref>`);
    if (refHtml < refSrc) issues.push(`Ref count drop: source=${refSrc}, html=${refHtml}`);

    const fnSrc =
      (cleanTex.match(/\\footnote\{/g) ?? []).length +
      (cleanTex.match(/\\footnotetext\{/g) ?? []).length;
    const fnHtml = (articleHtml.match(/class="eb-footnote-item"/g) ?? []).length;
    totalSourceFootnotes += fnSrc;
    totalHtmlFootnotes += fnHtml;
    if (fnHtml !== fnSrc) issues.push(`Footnote mismatch: source=${fnSrc}, html=${fnHtml}`);

    const cbSrc = (cleanTex.match(/\\commentbox\{/g) ?? []).length;
    const cbHtml = (articleHtml.match(/class="eb-commentbox(?:\s|")/g) ?? []).length;
    totalSourceCommentboxes += cbSrc;
    totalHtmlCommentboxes += cbHtml;
    if (cbHtml < cbSrc) issues.push(`CommentBox drop: source=${cbSrc}, html=${cbHtml}`);

    // D. Links & images on this page
    const curIds = routeIds.get(route) ?? new Set<string>();
    for (const m of articleHtml.matchAll(/href="([^"]+)"/g)) {
      const href = m[1];
      if (href.startsWith(('http://')) || href.startsWith('https://') || href.startsWith('mailto:')) continue;
      if (href.startsWith('#')) {
        const anc = href.slice(1);
        if (anc && !curIds.has(anc)) {
          brokenAnchors++;
          issues.push(`Broken local anchor ${href}`);
        }
      } else if (href.startsWith('/')) {
        const [pRaw, anc] = href.split('#');
        const p = pRaw.endsWith('/') ? pRaw : `${pRaw}/`;
        if (!routeIds.has(p)) {
          brokenRoutes++;
          issues.push(`Broken route ${href}`);
        } else if (anc && !routeIds.get(p)!.has(anc)) {
          brokenAnchors++;
          issues.push(`Broken cross-page anchor ${href}`);
        }
      }
    }

    for (const m of articleHtml.matchAll(/<img[^>]+src="([^"]+)"/g)) {
      const imgSrc = m[1];
      if (imgSrc.startsWith('http://') || imgSrc.startsWith('https://') || imgSrc.startsWith('data:')) continue;
      const imgAbs = path.join(distDir, imgSrc.replace(/^\//, ''));
      if (!fs.existsSync(imgAbs)) {
        missingImages++;
        issues.push(`Missing image asset ${imgSrc}`);
      }
    }

    pageDetails.push({
      pageId: page.pageId,
      sourceFile,
      route,
      cjkSourceCount: srcCjk.length,
      cjkHtmlCount: htmlCjk.length,
      cjkMatchedCount: matched,
      cjkRecall: recall,
      missingCjkSnippets: missingSnippets,
      mathSourceCount: mathSrc,
      mathHtmlCount: mathHtml,
      katexErrors,
      refSourceCount: refSrc,
      refHtmlCount: refHtml,
      footnoteSourceCount: fnSrc,
      footnoteHtmlCount: fnHtml,
      commentboxSourceCount: cbSrc,
      commentboxHtmlCount: cbHtml,
      issues,
    });
  }

  // 5. Optional .aux ground-truth numbering verification
  let auxSummary: ParityVerifyReport['auxSummary'];
  if (options.auxFile && fs.existsSync(options.auxFile)) {
    const auxMap = parseAuxLabels(options.auxFile);
    let matched = 0;
    const mismatched: Array<{ key: string; auxNumber: string; webNumber?: string }> = [];
    for (const [key, auxNum] of auxMap.entries()) {
      const target = bundle.xref.byKey[key];
      if (target && target.number === auxNum) {
        matched++;
      } else {
        mismatched.push({ key, auxNumber: auxNum, webNumber: target?.number });
      }
    }
    auxSummary = { totalAuxLabels: auxMap.size, matched, mismatched };
  }

  const overallRecall = totalSourceChars > 0 ? totalMatchedChars / totalSourceChars : 1;
  const passed =
    staleSources.length === 0 &&
    tamperedMdx.length === 0 &&
    totalKatexErrors === 0 &&
    missingRefs === 0 &&
    brokenAnchors === 0 &&
    brokenRoutes === 0 &&
    missingImages === 0 &&
    totalHtmlFootnotes === totalSourceFootnotes &&
    pagesWithMathDrop === 0 &&
    pageDetails.every((p) => p.issues.length === 0) &&
    (!auxSummary || auxSummary.mismatched.length === 0);

  return {
    bookId,
    pagesChecked: pageDetails.length,
    lockStatus: { hasLock, staleSources, tamperedMdx },
    cjkSummary: {
      totalSourceChars,
      totalHtmlChars,
      totalMatchedChars,
      overallRecall,
      pagesWithMissingSnippets,
    },
    mathSummary: {
      totalSourceMath,
      totalHtmlMath,
      katexErrors: totalKatexErrors,
      pagesWithMathDrop,
    },
    structureSummary: {
      totalSourceRefs,
      totalHtmlRefs,
      missingRefs,
      brokenAnchors,
      brokenRoutes,
      missingImages,
      totalSourceFootnotes,
      totalHtmlFootnotes,
      totalSourceCommentboxes,
      totalHtmlCommentboxes,
    },
    auxSummary,
    pageDetails,
    passed,
  };
}
