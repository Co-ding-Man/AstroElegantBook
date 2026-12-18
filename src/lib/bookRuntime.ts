import path from 'node:path';
import {
  listBookIds,
  loadBookSemanticBundle,
  normalizeLabelId,
  toDomAnchor,
  type BookSemanticBundle,
  type MathEnvKind,
  type XRefTarget,
} from '@eb/book-core';
import { SINGLE_BOOK_ID } from './siteConfig';

export interface BookRenderContext {
  bookId: string;
  pageId: string;
  bundle: BookSemanticBundle;
  seenKinds: Map<string, number>;
  exerciseSeq: { value: number };
  indexMarkSeq: { value: number };
  indexAnchorsByKey: Map<string, string[]>;
}

export function getBooksRootDir(): string {
  return path.resolve(process.cwd(), 'src/content/books');
}

export function getActiveBookIds(): string[] {
  const all = listBookIds(getBooksRootDir());
  if (!SINGLE_BOOK_ID) return all;
  if (!all.includes(SINGLE_BOOK_ID)) throw new Error(`Unknown SITE_BOOK: ${SINGLE_BOOK_ID}`);
  return [SINGLE_BOOK_ID];
}

export function getBookBundle(bookId: string): BookSemanticBundle {
  return loadBookSemanticBundle(getBooksRootDir(), bookId);
}

export function getAllBookBundles(): BookSemanticBundle[] {
  const root = getBooksRootDir();
  return getActiveBookIds().map((bookId) => loadBookSemanticBundle(root, bookId));
}

export function createBookRenderContext(
  bookId: string,
  pageId: string,
  bundle: BookSemanticBundle,
): BookRenderContext {
  const indexAnchorsByKey = new Map<string, string[]>();

  for (const entry of [...bundle.indices.main, ...bundle.indices.symbol]) {
    const key = `${entry.group}::${entry.term}::${entry.subterm ?? ''}`;
    for (const occ of entry.occurrences) {
      if (occ.pageId === pageId) {
        const list = indexAnchorsByKey.get(key) ?? [];
        list.push(occ.anchor);
        indexAnchorsByKey.set(key, list);
      }
    }
  }

  return {
    bookId,
    pageId,
    bundle,
    seenKinds: new Map<string, number>(),
    exerciseSeq: { value: 0 },
    indexMarkSeq: { value: 0 },
    indexAnchorsByKey,
  };
}

/**
 * Resolve exact book-core pageId from an Astro Content Layer collection entry.
 * Astro's glob loader strips trailing `/index` from entry.id, whereas book-core keeps `ch-01/index`.
 */
export function resolveBookAndPageFromEntry(entry: {
  id: string;
  filePath?: string;
  data?: { book?: string };
}): { bookId: string; pageId: string; routeParam: string } | null {
  const normalizedFilePath = entry.filePath?.replace(/\\/g, '/');
  if (normalizedFilePath) {
    const match = normalizedFilePath.match(/(?:^|\/)src\/content\/books\/([^/]+)\/(.+)\.(?:mdx?|MDX?)$/);
    if (match) {
      const bookId = entry.data?.book ?? match[1];
      const pageId = match[2];
      const routeParam = pageId.replace(/^\/+|\/+$/g, '').replace(/\/index$/i, '');
      return { bookId, pageId, routeParam };
    }
  }

  const normalizedId = entry.id.replace(/\\/g, '/');
  const slashIdx = normalizedId.indexOf('/');
  if (slashIdx <= 0) return null;

  const bookId = entry.data?.book ?? normalizedId.slice(0, slashIdx);
  const relId = normalizedId.slice(slashIdx + 1);
  const routeParam = relId.replace(/^\/+|\/+$/g, '').replace(/\/index$/i, '');
  return { bookId, pageId: relId, routeParam };
}

/**
 * Lookup an XRefTarget by key (raw, normalized, or DOM anchor).
 */
export function lookupXRefTarget(
  bundle: BookSemanticBundle,
  rawKey: string | undefined,
): XRefTarget | undefined {
  if (!rawKey) return undefined;
  const trimmed = rawKey.trim();
  if (!trimmed) return undefined;
  return (
    bundle.xref.byKey[trimmed] ??
    bundle.xref.byKey[normalizeLabelId(trimmed)] ??
    bundle.xref.byKey[toDomAnchor(trimmed)]
  );
}

/**
 * Resolve the XRefTarget for a math environment or equation during rendering,
 * always advancing ctx.seenKinds so positional indices stay aligned with book-core.
 */
export function resolveMathEnvTarget(
  ctx: BookRenderContext | undefined,
  kind: MathEnvKind,
  id?: string,
  rawLabel?: string,
): XRefTarget | undefined {
  if (!ctx) return undefined;
  const idx = ctx.seenKinds.get(kind) ?? 0;
  ctx.seenKinds.set(kind, idx + 1);

  const posTarget = ctx.bundle.xref.byPosition[`${ctx.pageId}:${kind}:${idx}`];
  if (posTarget) return posTarget;

  return lookupXRefTarget(ctx.bundle, id) ?? lookupXRefTarget(ctx.bundle, rawLabel);
}

/**
 * Resolve the XRefTarget for an ExerciseItem during rendering.
 */
export function resolveExerciseTarget(
  ctx: BookRenderContext | undefined,
  id?: string,
  rawLabel?: string,
): { target?: XRefTarget; seqIndex: number } {
  if (!ctx) return { seqIndex: 0 };
  const seqIndex = ctx.exerciseSeq.value;
  ctx.exerciseSeq.value += 1;

  const byKey = lookupXRefTarget(ctx.bundle, id) ?? lookupXRefTarget(ctx.bundle, rawLabel);
  if (byKey && byKey.pageId === ctx.pageId) {
    return { target: byKey, seqIndex };
  }

  const pageExercises = (ctx.bundle.xref.byPage[ctx.pageId] ?? []).filter(
    (t) => t.kind === 'exercise-item',
  );
  return { target: pageExercises[seqIndex] ?? byKey, seqIndex };
}

/**
 * Consume the exact IndexMark anchor assigned by book-core for the current page.
 */
export function resolveIndexMarkAnchor(
  ctx: BookRenderContext | undefined,
  opts: { term: string; subterm?: string; group?: 'main' | 'symbol'; id?: string; see?: string },
): string {
  if (opts.id) return toDomAnchor(opts.id);
  const group = opts.group === 'symbol' ? 'symbol' : 'main';
  if (ctx && !opts.see) {
    const key = `${group}::${opts.term}::${opts.subterm ?? ''}`;
    const queue = ctx.indexAnchorsByKey.get(key);
    if (queue && queue.length > 0) {
      return queue.shift()!;
    }
  }
  if (ctx) {
    ctx.indexMarkSeq.value += 1;
    return `idx-${toDomAnchor(ctx.pageId)}-${ctx.indexMarkSeq.value}`;
  }
  return `idx-${toDomAnchor(opts.term)}`;
}
