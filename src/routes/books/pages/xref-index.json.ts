import { bookParam, resolveBookParam } from '../../../lib/siteConfig';
import type { APIRoute } from 'astro';
import { getActiveBookIds, getBookBundle } from '../../../lib/bookRuntime';
import { stripLatexForPlainText } from '../../../lib/katexInline';

export function getStaticPaths() {
  return getActiveBookIds().map((book) => ({
    params: { book: bookParam(book) },
  }));
}

import type { QuickJumpItem } from '../../../lib/quickJump';

const JUMP_ENV_KINDS = new Set([
  'definition',
  'theorem',
  'lemma',
  'proposition',
  'corollary',
  'notation',
  'example',
  'axiom',
  'postulate',
  'equation',
  'exercise-item',
  'figure',
  'table',
]);

export const GET: APIRoute = ({ params }) => {
  const bookId = params.book && resolveBookParam(params.book);
  if (!bookId) {
    return new Response('[]', { status: 404 });
  }

  const bundle = getBookBundle(bookId);
  const { manifest, xref } = bundle;
  const items: QuickJumpItem[] = [];
  const seenUrls = new Set<string>();

  // 1. Pages (chapters, sections, exercises, frontmatter/backmatter)
  for (const page of manifest.pages) {
    if (page.role === 'cover') continue;
    const plainTitle = stripLatexForPlainText(page.title);
    let n = '';
    let l = '';
    let p = '';

    if (page.role === 'exercises') {
      n = page.section ? `习题 ${page.section}` : page.title;
      l = n;
      p = page.chapter !== undefined ? `第 ${page.chapter} 章` : '习题';
    } else if (page.section) {
      n = page.section;
      l = `${page.section} 节`;
      p = page.chapter !== undefined ? `第 ${page.chapter} 章` : '';
    } else if (page.role === 'chapter' && page.chapter !== undefined) {
      n = `第 ${page.chapter} 章`;
      l = n;
      p = '章首';
    } else {
      n = plainTitle;
      l = page.role === 'frontmatter' ? '前言' : '附录';
      p = '';
    }

    items.push({ n, k: page.role, l, t: plainTitle, p, u: page.route });
    seenUrls.add(page.route);
  }

  // 2. Numbered math environments, equations, and exercise items
  for (const target of xref.all) {
    if (!JUMP_ENV_KINDS.has(target.kind)) continue;
    if (!target.number) continue;

    const url = `${target.route}#${target.anchor}`;
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);

    const pageNode = manifest.byPageId[target.pageId];
    const pageCtx = pageNode
      ? pageNode.role === 'exercises'
        ? pageNode.section
          ? `习题 ${pageNode.section}`
          : pageNode.title
        : pageNode.section ??
          (pageNode.chapter !== undefined ? `第 ${pageNode.chapter} 章` : stripLatexForPlainText(pageNode.title))
      : '';

    const plainTitle = stripLatexForPlainText(target.title);

    if (target.kind === 'exercise-item') {
      const secCode = pageNode?.section ?? '';
      const n = secCode ? `${secCode} ${target.number}` : target.number;
      items.push({
        n,
        k: 'exercise-item',
        l: secCode ? `习题 ${secCode} · 第 ${target.number} 题` : `习题 ${target.number}`,
        t: plainTitle,
        p: pageCtx,
        u: url,
      });
    } else if (target.kind === 'equation') {
      items.push({
        n: target.number,
        k: 'equation',
        l: `式 (${target.number})`,
        t: plainTitle,
        p: pageCtx,
        u: url,
      });
    } else {
      items.push({
        n: target.number,
        k: target.kind,
        l: `${target.kindLabel} ${target.number}`,
        t: plainTitle,
        p: pageCtx,
        u: url,
      });
    }
  }

  return new Response(JSON.stringify(items), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
};
