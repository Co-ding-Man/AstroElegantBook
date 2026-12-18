import { visit } from 'unist-util-visit';

const CJK_CHAR_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const LATIN_DIGIT_RE = /[A-Za-z0-9]/;
const CJK_LATIN_RE = /([\u4e00-\u9fff\u3400-\u4dbf])([A-Za-z0-9])|([A-Za-z0-9])([\u4e00-\u9fff\u3400-\u4dbf])/g;
const LONG_ENGLISH_WORD_RE = /\b[A-Za-z]{9,}\b/g;
const TRAILING_PUNC_RE = /^([。．，、；：！？）】》”’…]+)/;
const URL_OR_EMAIL_RE = /^(?:https?:\/\/|mailto:|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,})/i;

const SKIP_PARENTS = new Set(['code', 'inlineCode', 'math', 'inlineMath', 'heading']);
const GLUE_JSX_NAMES = new Set(['Ref', 'FootnoteRef']);

function makeGapNode(isMdx) {
  if (isMdx) {
    return {
      type: 'mdxJsxTextElement',
      name: 'span',
      attributes: [
        { type: 'mdxJsxAttribute', name: 'className', value: 'eb-cjk-gap' },
        { type: 'mdxJsxAttribute', name: 'aria-hidden', value: 'true' },
      ],
      children: [],
    };
  }
  return {
    type: 'html',
    value: '<span class="eb-cjk-gap" aria-hidden="true"></span>',
  };
}

function makeEnSpan(word, isMdx) {
  if (isMdx) {
    return {
      type: 'mdxJsxTextElement',
      name: 'span',
      attributes: [{ type: 'mdxJsxAttribute', name: 'lang', value: 'en' }],
      children: [{ type: 'text', value: word }],
    };
  }
  return { type: 'html', value: `<span lang="en">${word}</span>` };
}

function makePuncGlue(el, punc, isMdx) {
  if (isMdx) {
    return {
      type: 'mdxJsxTextElement',
      name: 'span',
      attributes: [{ type: 'mdxJsxAttribute', name: 'className', value: 'eb-punc-glue' }],
      children: [el, { type: 'text', value: punc }],
    };
  }
  return {
    type: 'paragraph',
    children: [el, { type: 'text', value: punc }],
  };
}

function getEdgeChar(node, side) {
  if (!node) return '';
  if (node.type === 'text' || node.type === 'inlineCode') {
    const v = node.value ?? '';
    return v.length > 0 ? (side === 'first' ? v[0] : v[v.length - 1]) : '';
  }
  if (
    node.type === 'emphasis' ||
    node.type === 'strong' ||
    node.type === 'link' ||
    node.type === 'delete' ||
    (node.type === 'mdxJsxTextElement' && (node.name === 'span' || node.name === 'a' || node.name === 'em' || node.name === 'strong'))
  ) {
    const ch = node.children ?? [];
    if (ch.length === 0) return '';
    return getEdgeChar(side === 'first' ? ch[0] : ch[ch.length - 1], side);
  }
  return '';
}

function needsCjkLatinGap(leftChar, rightChar) {
  if (!leftChar || !rightChar) return false;
  return (
    (CJK_CHAR_RE.test(leftChar) && LATIN_DIGIT_RE.test(rightChar)) ||
    (LATIN_DIGIT_RE.test(leftChar) && CJK_CHAR_RE.test(rightChar))
  );
}

function isPureLatinInline(node) {
  if (!node) return false;
  let text = '';
  const collect = (n) => {
    if (typeof n.value === 'string') text += n.value;
    if (Array.isArray(n.children)) n.children.forEach(collect);
  };
  collect(node);
  return /[A-Za-z]{4,}/.test(text) && !CJK_CHAR_RE.test(text);
}

/**
 * Comprehensive W3C clreq / xeCJK typography remark plugin:
 * 1. Inserts zero-text `.eb-cjk-gap` between CJK ideographs and Latin/digits
 *    both inside text nodes AND across inline element boundaries (<em>, <strong>, <a>, <code>).
 * 2. Wraps long English words (>= 9 letters) with `<span lang="en">` so browsers can apply
 *    proper English `hyphens: auto` syllable breaking inside `lang="zh-CN"` pages.
 * 3. Glues prohibited-line-start CJK punctuation (。，、；：！？）】》”’) onto immediately
 *    preceding inline elements (<Ref>, <em>, <strong>, <code>, <a>) inside `.eb-punc-glue`
 *    so punctuation never orphans at the start of a line.
 */
export default function remarkCjkSpacing() {
  return (tree, file) => {
    const filePath = String(file?.path ?? file?.history?.[0] ?? '');
    const isMdx = !filePath || filePath.endsWith('.mdx');

    // Pass 1: Intra-text CJK-Latin gaps & long English word <span lang="en"> hyphenation hints
    visit(tree, (node, index, parent) => {
      if (!parent || typeof index !== 'number') return;
      if (node.type !== 'text' || typeof node.value !== 'string') return;
      if (SKIP_PARENTS.has(parent.type)) return;
      if (parent.type === 'mdxJsxTextElement' && (parent.name === 'span' || parent.name === 'a')) return;
      if (parent.type === 'link' && URL_OR_EMAIL_RE.test(node.value.trim())) return;

      const text = node.value;
      CJK_LATIN_RE.lastIndex = 0;
      LONG_ENGLISH_WORD_RE.lastIndex = 0;
      const hasGap = CJK_LATIN_RE.test(text);
      const hasLongEn = isMdx && LONG_ENGLISH_WORD_RE.test(text);
      if (!hasGap && !hasLongEn) return;

      // First split on CJK-Latin boundaries
      const segments = [];
      let lastIdx = 0;
      CJK_LATIN_RE.lastIndex = 0;
      let match;
      while ((match = CJK_LATIN_RE.exec(text)) !== null) {
        const splitPos = match.index + 1;
        if (splitPos > lastIdx) {
          segments.push({ type: 'text', value: text.slice(lastIdx, splitPos) });
        }
        segments.push(makeGapNode(isMdx));
        lastIdx = splitPos;
        CJK_LATIN_RE.lastIndex = splitPos;
      }
      if (lastIdx < text.length) {
        segments.push({ type: 'text', value: text.slice(lastIdx) });
      }

      // Then wrap long English words (>= 9 chars) inside text segments with <span lang="en">
      const finalNodes = [];
      for (const seg of segments) {
        if (!isMdx || seg.type !== 'text') {
          finalNodes.push(seg);
          continue;
        }
        const t = seg.value;
        LONG_ENGLISH_WORD_RE.lastIndex = 0;
        if (!LONG_ENGLISH_WORD_RE.test(t)) {
          finalNodes.push(seg);
          continue;
        }
        let pos = 0;
        LONG_ENGLISH_WORD_RE.lastIndex = 0;
        let wm;
        while ((wm = LONG_ENGLISH_WORD_RE.exec(t)) !== null) {
          if (wm.index > pos) {
            finalNodes.push({ type: 'text', value: t.slice(pos, wm.index) });
          }
          finalNodes.push(makeEnSpan(wm[0], isMdx));
          pos = wm.index + wm[0].length;
        }
        if (pos < t.length) {
          finalNodes.push({ type: 'text', value: t.slice(pos) });
        }
      }

      if (finalNodes.length > 1 || (finalNodes.length === 1 && finalNodes[0] !== node)) {
        parent.children.splice(index, 1, ...finalNodes);
        return index + finalNodes.length;
      }
    });

    // Pass 2: Cross-element CJK-Latin gaps (e.g. `著作<em>Linear Algebra</em>第四版`)
    //         and trailing punctuation glue for <Ref>/<em>/<strong>/<code>/<a>
    visit(tree, (node) => {
      if (!Array.isArray(node.children) || node.children.length < 2) return;
      if (SKIP_PARENTS.has(node.type)) return;
      if (node.type === 'mdxJsxTextElement' && node.name === 'span') return;

      const children = node.children;
      const out = [];

      for (let i = 0; i < children.length; i++) {
        let cur = children[i];

        // Tag pure-Latin emphasis/strong runs with lang="en" via wrapper? No, Pass 1 already tagged long words.
        // Cross-element CJK <-> Latin/digit gap before `cur`
        if (out.length > 0) {
          const prev = out[out.length - 1];
          const isPrevGap =
            prev?.type === 'mdxJsxTextElement' &&
            prev.name === 'span' &&
            prev.attributes?.some((a) => a.name === 'className' && a.value === 'eb-cjk-gap');
          if (!isPrevGap) {
            const leftChar = getEdgeChar(prev, 'last');
            const rightChar = getEdgeChar(cur, 'first');
            if (needsCjkLatinGap(leftChar, rightChar)) {
              out.push(makeGapNode(isMdx));
            }
          }
        }

        // Glue immediately following closing CJK punctuation ONLY onto atomic short elements
        // (<Ref>, <FootnoteRef>, short <code>). Never wrap <em>/<strong>/<a> in white-space:nowrap
        // so styled prose phrases wrap naturally across lines!
        const canGlue =
          isMdx &&
          ((cur.type === 'inlineCode' && typeof cur.value === 'string' && cur.value.length <= 16) ||
            (cur.type === 'mdxJsxTextElement' && GLUE_JSX_NAMES.has(cur.name)));

        const next = i + 1 < children.length ? children[i + 1] : null;
        if (canGlue && next && next.type === 'text' && typeof next.value === 'string') {
          const pm = next.value.match(TRAILING_PUNC_RE);
          if (pm) {
            const punc = pm[1];
            next.value = next.value.slice(punc.length);
            cur = makePuncGlue(cur, punc, isMdx);
          }
        }

        out.push(cur);
      }

      node.children = out.filter((n) => !(n.type === 'text' && n.value === ''));
    });
  };
}
