import { visit } from 'unist-util-visit';

const CJK_OR_WORD_RE = /[\u4e00-\u9fff\u3400-\u4dbfA-Za-z0-9]/;
// CJK closing / prohibited-line-start punctuation (W3C clreq)
const TRAILING_PUNC_RE = /^([。．，、；：！？）】》”’…]+)/;

function getLastChar(node) {
  if (!node) return '';
  if (typeof node.value === 'string' && node.value.length > 0) {
    return node.value[node.value.length - 1];
  }
  if (Array.isArray(node.children) && node.children.length > 0) {
    return getLastChar(node.children[node.children.length - 1]);
  }
  return '';
}

function getFirstChar(node) {
  if (!node) return '';
  if (typeof node.value === 'string' && node.value.length > 0) {
    return node.value[0];
  }
  if (Array.isArray(node.children) && node.children.length > 0) {
    return getFirstChar(node.children[0]);
  }
  return '';
}

/**
 * Converts remark-math `inlineMath` and `math` nodes inside MDX body content
 * into lightweight `<KaTeX tex="..." />` / `<KaTeX tex="..." display />` JSX nodes.
 *
 * Also handles two W3C clreq / xeCJK typography rules:
 * 1. Attaches `spaceBefore` / `spaceAfter` when inline math touches CJK/ASCII word chars
 *    (never next to full-width CJK punctuation).
 * 2. Glues immediately following prohibited-line-start CJK punctuation (e.g. `。`, `，`, `）`)
 *    onto `<KaTeX trailingPunc="。" />` so punctuation never orphans at the start of a new line.
 */
export default function remarkMathToComponent() {
  return (tree, file) => {
    const filePath = String(file?.path ?? file?.history?.[0] ?? '');
    if (filePath && !filePath.endsWith('.mdx')) return;

    visit(tree, (node, index, parent) => {
      if (!parent || typeof index !== 'number') return;
      if (parent.type === 'heading') return;

      if (node.type === 'inlineMath') {
        const prevNode = index > 0 ? parent.children[index - 1] : null;
        const nextNode = index + 1 < parent.children.length ? parent.children[index + 1] : null;
        const prevChar = getLastChar(prevNode);

        // Glue immediately trailing closing CJK punctuation onto the math component
        let trailingPunc = '';
        if (nextNode && nextNode.type === 'text' && typeof nextNode.value === 'string') {
          const m = nextNode.value.match(TRAILING_PUNC_RE);
          if (m) {
            trailingPunc = m[1];
            nextNode.value = nextNode.value.slice(trailingPunc.length);
          }
        }

        const nextChar = trailingPunc ? '' : getFirstChar(nextNode);

        const attributes = [
          { type: 'mdxJsxAttribute', name: 'tex', value: node.value ?? '' },
        ];
        if (CJK_OR_WORD_RE.test(prevChar)) {
          attributes.push({ type: 'mdxJsxAttribute', name: 'spaceBefore', value: null });
        }
        if (CJK_OR_WORD_RE.test(nextChar)) {
          attributes.push({ type: 'mdxJsxAttribute', name: 'spaceAfter', value: null });
        }
        if (trailingPunc) {
          attributes.push({ type: 'mdxJsxAttribute', name: 'trailingPunc', value: trailingPunc });
        }

        parent.children[index] = {
          type: 'mdxJsxTextElement',
          name: 'KaTeX',
          attributes,
          children: [],
        };
      } else if (node.type === 'math') {
        parent.children[index] = {
          type: 'mdxJsxFlowElement',
          name: 'KaTeX',
          attributes: [
            { type: 'mdxJsxAttribute', name: 'tex', value: node.value ?? '' },
            { type: 'mdxJsxAttribute', name: 'display', value: null },
          ],
          children: [],
        };
      }
    });
  };
}
