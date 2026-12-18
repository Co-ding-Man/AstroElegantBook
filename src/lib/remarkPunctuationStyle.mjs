import fs from 'node:fs';
import path from 'node:path';

/**
 * Remark plugin: applies per-book Chinese punctuation style (`punctuationStyle: "cn-dot"`
 * in `book.config.json`), mapping standard hollow Chinese full stop `。` (U+3002) to
 * scientific fullwidth dot `．` (U+FF0E) in prose text, component titles/captions, and
 * KaTeX math strings (`\text{。}` -> `\text{．}`), faithfully mirroring XeLaTeX's
 * `Mapping=fullwidth-stop` without altering `.tex` or `.mdx` source files.
 *
 * Skips code blocks (`code`, `inlineCode`) and URLs so technical text is never mutated.
 */

const SKIP_NODE_TYPES = new Set(['code', 'inlineCode']);
const TRANSFORM_ATTR_NAMES = new Set(['tex', 'title', 'caption', 'trailingPunc']);

const bookStyleCache = new Map();

function resolveBookPunctuationStyle(filePath) {
  if (!filePath) return 'cn-circle';
  const normalized = filePath.replace(/\\/g, '/');
  const match = normalized.match(/^(.*\/src\/content\/books\/[^/]+)\//);
  if (!match) return 'cn-circle';
  const bookDir = match[1];
  if (bookStyleCache.has(bookDir)) {
    return bookStyleCache.get(bookDir);
  }
  let style = 'cn-circle';
  try {
    const cfgPath = path.join(bookDir, 'book.config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed?.punctuationStyle === 'cn-dot') {
        style = 'cn-dot';
      }
    }
  } catch {
    style = 'cn-circle';
  }
  bookStyleCache.set(bookDir, style);
  return style;
}

function walkAndReplace(node) {
  if (!node || SKIP_NODE_TYPES.has(node.type)) return;

  if (node.type === 'text' || node.type === 'math' || node.type === 'inlineMath') {
    if (typeof node.value === 'string' && node.value.includes('。')) {
      node.value = node.value.replace(/。/g, '．');
    }
  }

  if (
    (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') &&
    Array.isArray(node.attributes)
  ) {
    for (const attr of node.attributes) {
      if (
        attr?.type === 'mdxJsxAttribute' &&
        TRANSFORM_ATTR_NAMES.has(attr.name) &&
        typeof attr.value === 'string' &&
        attr.value.includes('。')
      ) {
        attr.value = attr.value.replace(/。/g, '．');
      }
    }
  }

  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      walkAndReplace(child);
    }
  }
}

export default function remarkPunctuationStyle() {
  return (tree, file) => {
    const filePath = file?.history?.[0] ?? file?.path ?? '';
    if (resolveBookPunctuationStyle(filePath) !== 'cn-dot') {
      return;
    }
    walkAndReplace(tree);
  };
}
