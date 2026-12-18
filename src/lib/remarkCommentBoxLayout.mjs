/**
 * Remark plugin: prevents tall right-floated `<CommentBox>` margin notes from
 * leaving awkward empty whitespace on the left when followed immediately by a
 * clearing block environment (`<Proof>`, `<Theorem>`, `<Definition>`, headings,
 * display math, etc.) or by a single short bridge paragraph before one.
 *
 * Works at build time (zero client JS, zero layout shift) for both LaTeX-imported
 * and handwritten MDX books. Authors can still explicitly override via
 * `<CommentBox layout="margin">` or `<CommentBox layout="inline">`.
 */

const CLEARING_JSX_NAMES = new Set([
  'Proof',
  'Theorem',
  'Definition',
  'Lemma',
  'Proposition',
  'Corollary',
  'Axiom',
  'Postulate',
  'Notation',
  'Example',
  'Remark',
  'Note',
  'Hint',
  'StepBox',
  'SpecialAssumption',
  'ProblemSet',
  'StoryEpigraph',
  'FootnoteList',
  'Equation',
  'ChapterFigure',
]);

function isClearingBlock(node) {
  if (!node) return true;
  if (node.type === 'heading' || node.type === 'math' || node.type === 'thematicBreak') {
    return true;
  }
  if (node.type === 'mdxJsxFlowElement') {
    if (CLEARING_JSX_NAMES.has(node.name)) return true;
    if (node.name === 'div' || node.name === 'figure') {
      const clsAttr = (node.attributes ?? []).find(
        (a) => a.type === 'mdxJsxAttribute' && (a.name === 'className' || a.name === 'class'),
      );
      const cls = typeof clsAttr?.value === 'string' ? clsAttr.value : '';
      if (/\b(?:eb-minipage-row|eb-figure-side|eb-table-wrap|eb-center)\b/.test(cls)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Estimate visible reading length (in approximate CJK-character equivalents)
 * of a Markdown/MDX AST subtree for height-ratio comparison.
 */
function measureVisualChars(node) {
  if (!node) return 0;
  if (node.type === 'text') {
    let units = 0;
    for (const ch of node.value ?? '') {
      // CJK / fullwidth chars count as 1 unit; ASCII chars count as ~0.55 unit
      units += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 1 : 0.55;
    }
    return units;
  }
  if (node.type === 'inlineMath' || node.type === 'inlineCode') {
    // Strip LaTeX macro names roughly to estimate rendered width
    const cleaned = (node.value ?? '').replace(/\\[a-zA-Z]+/g, 'x').replace(/[{}^_\s]/g, '');
    return Math.max(1.5, cleaned.length * 0.6);
  }
  if (node.type === 'math') {
    return 40;
  }
  if (node.type === 'mdxJsxTextElement' || node.type === 'mdxJsxFlowElement') {
    if (node.name === 'KaTeX') {
      const texAttr = (node.attributes ?? []).find(
        (a) => a.type === 'mdxJsxAttribute' && a.name === 'tex',
      );
      const tex = typeof texAttr?.value === 'string' ? texAttr.value : '';
      const displayAttr = (node.attributes ?? []).find(
        (a) => a.type === 'mdxJsxAttribute' && a.name === 'display',
      );
      if (displayAttr) return 40;
      const cleaned = tex.replace(/\\[a-zA-Z]+/g, 'x').replace(/[{}^_\s]/g, '');
      return Math.max(1.5, cleaned.length * 0.6);
    }
    if (node.name === 'Ref') return 4;
    if (node.name === 'IndexMark' || node.name === 'FootnoteRef') return 0;
  }
  if (Array.isArray(node.children)) {
    let sum = 0;
    for (const child of node.children) {
      sum += measureVisualChars(child);
    }
    return sum;
  }
  return 0;
}

function hasExplicitLayoutAttr(node) {
  return (node.attributes ?? []).some(
    (a) => a.type === 'mdxJsxAttribute' && a.name === 'layout',
  );
}

function setInlineLayoutAttr(node) {
  if (!Array.isArray(node.attributes)) node.attributes = [];
  node.attributes.push({
    type: 'mdxJsxAttribute',
    name: 'layout',
    value: 'inline',
  });
}

function processContainer(container) {
  const children = container?.children;
  if (!Array.isArray(children)) return;

  for (let i = 0; i < children.length; i++) {
    const node = children[i];
    if (
      node &&
      node.type === 'mdxJsxFlowElement' &&
      node.name === 'CommentBox' &&
      !hasExplicitLayoutAttr(node)
    ) {
      const next1 = children[i + 1];
      const next2 = children[i + 2];

      if (isClearingBlock(next1)) {
        setInlineLayoutAttr(node);
      } else if (next1?.type === 'paragraph' && isClearingBlock(next2)) {
        // Right margin box (~16.5rem, 0.85rem font) holds ~16 CJK chars/line + vertical padding (~1.6 lines).
        // Left column beside float (~370px, 1.02rem font) holds ~21 CJK chars/line.
        const cbChars = measureVisualChars(node);
        const pChars = measureVisualChars(next1);
        const cbLines = Math.ceil(cbChars / 16) + 1.6;
        const pLines = Math.ceil(pChars / 21);
        if (cbLines > pLines + 1.5) {
          setInlineLayoutAttr(node);
        }
      }
    }

    if (Array.isArray(node?.children)) {
      processContainer(node);
    }
  }
}

export default function remarkCommentBoxLayout() {
  return (tree) => {
    processContainer(tree);
  };
}
