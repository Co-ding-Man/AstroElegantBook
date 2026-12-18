// Cross-page Document cache (fetched at most once per route)
const pageDocCache = new Map<string, Document>();
const pageInFlight = new Map<string, Promise<Document | null>>();

export function isFootnoteLink(link: HTMLAnchorElement): boolean {
  return (
    link.classList.contains('eb-fn-ref__link') ||
    link.hasAttribute('data-footnote-ref')
  );
}

export function parseRefUrl(link: HTMLAnchorElement): {
  href: string;
  pathname: string;
  anchor: string;
  isSamePage: boolean;
} | null {
  const rawHref = link.getAttribute('href');
  if (!rawHref) return null;
  try {
    const url = new URL(rawHref, window.location.href);
    if (url.origin !== window.location.origin) return null;
    const anchor = decodeURIComponent(url.hash.replace(/^#/, ''));
    if (!anchor) return null;
    return {
      href: rawHref,
      pathname: url.pathname,
      anchor,
      isSamePage: url.pathname === window.location.pathname,
    };
  } catch {
    return null;
  }
}

async function fetchPageDoc(pathname: string): Promise<Document | null> {
  const cached = pageDocCache.get(pathname);
  if (cached) return cached;

  const inflight = pageInFlight.get(pathname);
  if (inflight) return inflight;

  const promise = (async () => {
    try {
      const res = await fetch(pathname, { credentials: 'same-origin' });
      if (!res.ok) return null;
      const html = await res.text();
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, 'text/html');
      pageDocCache.set(pathname, doc);
      return doc;
    } catch {
      return null;
    } finally {
      pageInFlight.delete(pathname);
    }
  })();

  pageInFlight.set(pathname, promise);
  return promise;
}

function sanitizeClonedNode(
  node: HTMLElement,
  sourcePathname: string,
  isSamePage: boolean,
  sourcePageLabel: string,
): HTMLElement {
  const clone = node.cloneNode(true) as HTMLElement;

  // Remove any nested live transclusion trays if cloning from current page
  clone.querySelectorAll('.eb-transclude-tray').forEach((el) => el.remove());

  // Strip all IDs to prevent duplicate DOM IDs
  clone.removeAttribute('id');
  clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));

  // Remove copy/anchor `#` links, proof toggles, TeX copy buttons, and footnote backref arrows inside preview
  clone
    .querySelectorAll(
      '.eb-env__anchor, .eb-exercise-item__anchor, .eb-proof__toggle, .eb-math-copy-btn, .eb-math-open, .eb-footnote-item__backref, [data-footnote-backref]',
    )
    .forEach((el) => el.remove());
  if (clone.dataset.collapsed === 'true') {
    clone.dataset.collapsed = 'false';
  }
  clone.querySelectorAll<HTMLElement>('[data-collapsed="true"]').forEach((el) => {
    el.dataset.collapsed = 'false';
  });

  // Clear active state on any cloned Ref links
  clone.querySelectorAll('a.eb-ref.is-expanded').forEach((el) => {
    el.classList.remove('is-expanded');
    el.removeAttribute('aria-expanded');
    el.removeAttribute('aria-controls');
  });

  // Rewrite page-local #hash links when fetched from another page so nested refs stay valid
  if (!isSamePage) {
    clone.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach((a) => {
      const h = a.getAttribute('href');
      if (h && h.length > 1) {
        a.setAttribute('href', `${sourcePathname}${h}`);
        if (a.classList.contains('eb-ref') && a.dataset.refPage === '本页' && sourcePageLabel) {
          a.dataset.refPage = sourcePageLabel;
        }
      }
    });
  }

  return clone;
}

function buildPageSummaryCard(doc: Document): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'eb-ref-page-preview';

  const eyebrow = doc.querySelector('.eb-article-eyebrow')?.textContent?.trim();
  const titleEl = doc.querySelector('.eb-article-title');
  const firstPara = Array.from(doc.querySelectorAll<HTMLElement>('.eb-prose > p')).find(
    (p) => (p.textContent?.trim().length ?? 0) > 12,
  );

  if (eyebrow) {
    const eb = document.createElement('div');
    eb.className = 'eb-ref-page-preview__eyebrow';
    eb.textContent = eyebrow;
    wrap.appendChild(eb);
  }

  if (titleEl) {
    const h = document.createElement('div');
    h.className = 'eb-ref-page-preview__title';
    h.innerHTML = titleEl.innerHTML;
    wrap.appendChild(h);
  }

  if (firstPara) {
    const p = firstPara.cloneNode(true) as HTMLElement;
    p.className = 'eb-ref-page-preview__excerpt';
    p.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    wrap.appendChild(p);
  }

  return wrap;
}

export async function loadRefPreviewContent(link: HTMLAnchorElement): Promise<HTMLElement | null> {
  const parsed = parseRefUrl(link);
  if (!parsed) return null;

  const doc = parsed.isSamePage ? document : await fetchPageDoc(parsed.pathname);
  if (!doc) return null;

  const target = doc.getElementById(parsed.anchor);
  if (!target) return null;

  if (target.classList.contains('eb-page-anchor')) {
    return buildPageSummaryCard(doc);
  }

  if (target.classList.contains('eb-footnote-item') || isFootnoteLink(link)) {
    const bodySource =
      target.querySelector<HTMLElement>('.eb-footnote-item__body') ?? target;
    const sanitized = sanitizeClonedNode(
      bodySource,
      parsed.pathname,
      parsed.isSamePage,
      link.dataset.refPage ?? '',
    );
    const wrap = document.createElement('div');
    wrap.className = 'eb-footnote-preview';
    if (sanitized.tagName === 'LI') {
      while (sanitized.firstChild) wrap.appendChild(sanitized.firstChild);
    } else {
      wrap.appendChild(sanitized);
    }
    return wrap;
  }

  return sanitizeClonedNode(
    target,
    parsed.pathname,
    parsed.isSamePage,
    link.dataset.refPage ?? '',
  );
}
