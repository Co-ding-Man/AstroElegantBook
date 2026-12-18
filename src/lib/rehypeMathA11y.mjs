import { visit } from 'unist-util-visit';

function resolveAltForSrc(src, books) {
  if (typeof src !== 'string' || !src) return undefined;
  const clean = src.split(/[?#]/)[0];
  const filename = clean.split('/').pop() ?? '';
  const basename = filename.replace(/\.[^.]+$/, '');
  const bookId = process.env.SITE_BOOK_PATH && clean.startsWith(process.env.SITE_BOOK_PATH) ? process.env.SITE_BOOK : clean.match(/^\/books\/([^/]+)\//)?.[1];
  return books[bookId]?.[basename];
}

export default function rehypeMathA11y(books) {
  return (tree) => {
    visit(tree, (node) => {
      // Standard HAST <img>
      if (node.type === 'element' && node.tagName === 'img') {
        const props = node.properties ?? (node.properties = {});
        const currentAlt = typeof props.alt === 'string' ? props.alt.trim() : '';
        if (!currentAlt) {
          const suggested = resolveAltForSrc(props.src, books);
          if (suggested) props.alt = suggested;
        }
        return;
      }

      // MDX JSX <img src="..." alt="" />
      if (
        (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') &&
        node.name === 'img' &&
        Array.isArray(node.attributes)
      ) {
        const srcAttr = node.attributes.find(
          (a) => a.type === 'mdxJsxAttribute' && a.name === 'src',
        );
        const srcVal = typeof srcAttr?.value === 'string' ? srcAttr.value : '';
        const altAttr = node.attributes.find(
          (a) => a.type === 'mdxJsxAttribute' && a.name === 'alt',
        );
        const currentAlt = typeof altAttr?.value === 'string' ? altAttr.value.trim() : '';
        if (!currentAlt) {
          const suggested = resolveAltForSrc(srcVal, books);
          if (suggested) {
            if (altAttr) {
              altAttr.value = suggested;
            } else {
              node.attributes.push({ type: 'mdxJsxAttribute', name: 'alt', value: suggested });
            }
          }
        }
      }
    });
  };
}
