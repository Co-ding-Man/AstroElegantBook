// Public server-side imports for author-provided Astro pages.
export { default as BaseLayout } from './layouts/BaseLayout.astro';
export { default as ThemeToggle } from './components/book/ThemeToggle.astro';
export { default as SearchModal } from './components/book/SearchModal.astro';
export { default as PublicationInfo } from './components/book/PublicationInfo.astro';
export { default as CoverEquation } from './components/book/CoverEquation.astro';
export { default as ContinueReading } from './components/book/ContinueReading.astro';
export { default as BookToc } from './components/book/BookToc.astro';
export { renderInlineMathHtml } from './lib/katexInline';
export { IS_SINGLE_BOOK_MODE, getBookHomeHref } from './lib/siteConfig';
export { bookBase, type BookSemanticBundle } from '@eb/book-core';
export { websiteNotices } from './lib/websiteNotices';
