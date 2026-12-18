/**
 * Site deployment mode configuration.
 *
 * - Default (unset `SITE_BOOK`): multi-book bookshelf platform (`/` lists all books).
 * - Single-book standalone mode (`SITE_BOOK=sample-guide`): builds and indexes ONLY that book,
 *   renders its dedicated publication cover & TOC directly at `/`, and hides multi-book "书架" chrome.
 */
export const SINGLE_BOOK_ID: string | undefined =
  process.env.SITE_BOOK?.trim() || undefined;

export const IS_SINGLE_BOOK_MODE: boolean = Boolean(SINGLE_BOOK_ID);

export function getBookHomeHref(bookId: string): string {
  if (IS_SINGLE_BOOK_MODE && SINGLE_BOOK_ID === bookId) {
    return '/';
  }
  return `/books/${bookId}/`;
}

// Public route parameters can differ from the stable internal book ID.
export function bookParam(id: string): string {
  return SINGLE_BOOK_ID === id && process.env.SITE_BOOK_PATH
    ? process.env.SITE_BOOK_PATH.slice(1, -1) : id;
}
export function resolveBookParam(param: string): string {
  return SINGLE_BOOK_ID ?? param;
}
