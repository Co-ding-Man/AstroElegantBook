export function initBookmarks() {
  const metaEl = document.getElementById('eb-reader-enhancements-meta');
  const bookId = metaEl?.dataset.bookId ?? '';
  const currentRoute = metaEl?.dataset.currentRoute ?? '';
  const currentLabel = metaEl?.dataset.currentLabel ?? '';
  // Continue Reading Auto-Bookmark & Scroll Resume
  // Font loading can move a deep link out of view after the browser has
  // scrolled to it. Never override a reader who already started navigating.
  function afterFontsIfIdle(align: () => void) {
    const pending = new AbortController();
    const cancel = () => pending.abort();
    for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'hashchange', 'pagehide']) {
      window.addEventListener(event, cancel, { passive: true, signal: pending.signal });
    }
    const alignTarget = async () => {
      await document.fonts.ready;
      if (pending.signal.aborted) return;
      cancel();
      align();
    };
    if (document.readyState === 'complete') void alignTarget();
    else window.addEventListener('load', alignTarget, { once: true, signal: pending.signal });
  }

  if (location.hash) {
    afterFontsIfIdle(() => {
      // The browser may not assign :target until after DOMContentLoaded.
      const target = document.querySelector<HTMLElement>('.eb-prose :target');
      if (!target) return;
      const rect = target.getBoundingClientRect();
      if (rect.top >= innerHeight || rect.bottom <= 0) {
        target.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    });
  }

  if (bookId && currentRoute) {
    const storageKey = `eb-last-read:${bookId}`;
    // Capture original article anchors before inline reference previews are inserted.
    const anchors = document.querySelectorAll<HTMLElement>(
      '.eb-prose :is(.eb-env, .eb-exercise-item, .eb-equation, h2, h3, figure)[id]',
    );
    const readingLine = 80;
    function bookmarkPosition() {
      if (window.scrollY <= readingLine) return;
      for (const anchor of anchors) {
        const { top, bottom, height } = anchor.getBoundingClientRect();
        if (!height || bottom <= readingLine) continue;
        // Avoid attaching a long unmarked passage to a distant heading.
        if (top > readingLine + 80) return;
        return {
          anchor: anchor.id,
          offset: Math.max(0, top - readingLine),
          fraction: Math.max(0, (readingLine - top) / height),
        };
      }
    }
    let restoring = false;

    // Resume scroll position if navigated with `?resume=1` and no #hash
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('resume') === '1' && !window.location.hash) {
      try {
        const savedRaw = localStorage.getItem(storageKey);
        if (savedRaw) {
          const saved = JSON.parse(savedRaw);

          if (saved?.route === currentRoute && typeof saved.scrollY === 'number' && saved.scrollY > 80) {
            restoring = true;
            afterFontsIfIdle(() => {
              const target = saved.anchor && Array.from(anchors).find(el => el.id === saved.anchor);
              const rect = target && target.getBoundingClientRect();
              let top = saved.scrollY;
              if (rect?.height && Number.isFinite(saved.fraction) && Number.isFinite(saved.offset)) {
                top = window.scrollY + rect.top + rect.height * saved.fraction - readingLine - saved.offset;
              }
              window.scrollTo({ top, behavior: 'instant' });
            });
          }
        }
        // Clean `?resume=1` from URL bar without adding history entry
        urlParams.delete('resume');
        const cleanSearch = urlParams.toString();
        const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
        window.history.replaceState(null, '', cleanUrl);
      } catch {
        // ignore
      }
    }

    const saveBookmark = () => {
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            route: currentRoute,
            label: currentLabel || document.title,
            scrollY: Math.round(window.scrollY || 0),
            ...bookmarkPosition(),
            updatedAt: Date.now(),
          }),
        );
      } catch {
        // ignore storage quota/privacy errors
      }
    };

    if (!restoring) saveBookmark();
    let saveTimer: number | null = null;
    window.addEventListener('pagehide', () => {
      if (saveTimer !== null) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
        saveBookmark();
      }
    });
    window.addEventListener(
      'scroll',
      () => {
        if (saveTimer !== null) window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => {
          saveTimer = null;
          saveBookmark();
        }, 450);
      },
      { passive: true },
    );
  }
}
