export function initNavigation() {
  const root = document.documentElement;
  const prefersReducedMotion = () =>
    Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // Focus Mode Toggle (collapse/expand sidebars)
  const focusBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-focus-toggle]'));
  function syncFocusBtns() {
    const isFocus = root.dataset.focusMode === 'true';
    const label = isFocus ? '退出专注阅读模式（恢复侧栏）' : '进入专注阅读模式（收起侧栏）';
    focusBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(isFocus));
      btn.setAttribute('aria-label', label);
      btn.title = label;
      btn.classList.toggle('is-active', isFocus);
    });
  }
  focusBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = root.dataset.focusMode !== 'true';
      if (next) root.dataset.focusMode = 'true';
      else delete root.dataset.focusMode;
      try {
        localStorage.setItem('eb-focus-mode', String(next));
      } catch {
        // ignore
      }
      syncFocusBtns();
      window.dispatchEvent(new Event('resize'));
    });
  });
  syncFocusBtns();

  // Reading Progress Bar & Back-to-Top Floating Button
  const progressBar = document.querySelector<HTMLElement>('[data-reading-progress]');
  const backToTopBtn = document.querySelector<HTMLButtonElement>('[data-back-to-top]');
  let rafPending = false;

  function updateScrollUI() {
    rafPending = false;
    const docEl = document.documentElement;
    const scrollTop = window.scrollY || docEl.scrollTop || 0;
    const maxScroll = Math.max(0, docEl.scrollHeight - window.innerHeight);

    if (progressBar) {
      const ratio = maxScroll > 40 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0;
      progressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }

    if (backToTopBtn) {
      const show = scrollTop > 420;
      backToTopBtn.hidden = !show;
      backToTopBtn.classList.toggle('is-visible', show);
    }
  }

  window.addEventListener(
    'scroll',
    () => {
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(updateScrollUI);
      }
    },
    { passive: true },
  );
  updateScrollUI();

  backToTopBtn?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  });

  // Mobile Collapsible TOC Auto-Close
  const mobileToc = document.querySelector<HTMLDetailsElement>('[data-mobile-toc]');
  mobileToc?.addEventListener('click', (e) => {
    const link = (e.target as HTMLElement | null)?.closest('a[href^="#"]');
    if (link) {
      mobileToc.open = false;
    }
  });

  // Sidebar Auto-Scroll to Active Chapter Link (without scrolling window)
  const sidebarSticky = document.querySelector<HTMLElement>('.eb-sidebar-col .eb-sidebar-sticky');
  const activeSidebarLink = sidebarSticky?.querySelector<HTMLElement>('.eb-sidebar-link.is-active');
  if (sidebarSticky && activeSidebarLink) {
    const cRect = sidebarSticky.getBoundingClientRect();
    const lRect = activeSidebarLink.getBoundingClientRect();
    if (lRect.top < cRect.top + 32 || lRect.bottom > cRect.bottom - 32) {
      const targetTop =
        sidebarSticky.scrollTop + (lRect.top - cRect.top) - sidebarSticky.clientHeight * 0.38;
      sidebarSticky.scrollTop = Math.max(0, targetTop);
    }
  }

  // Keyboard Shortcuts (`/` search, `[` prev page, `]` next page)
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const active = document.activeElement as HTMLElement | null;
    if (
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.tagName === 'SELECT' ||
        active.isContentEditable)
    ) {
      return;
    }
    // Keep page shortcuts out of dialogs and the reading settings popover.
    if (document.querySelector('dialog[open], [data-reader-settings-panel]:not([hidden]), #eb-ref-popover:focus-within')) return;
    const searchModal = document.getElementById('eb-search-modal');
    const mobileDrawer = document.getElementById('eb-mobile-drawer');
    if ((searchModal && !searchModal.hidden) || (mobileDrawer && !mobileDrawer.hidden)) {
      return;
    }

    if (e.key === '/') {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('eb-open-search'));
    } else if (e.key === '[') {
      const prev = document.querySelector<HTMLAnchorElement>('a.eb-pagination__card[rel="prev"]');
      if (prev?.href) {
        e.preventDefault();
        window.location.href = prev.href;
      }
    } else if (e.key === ']') {
      const next = document.querySelector<HTMLAnchorElement>('a.eb-pagination__card[rel="next"]');
      if (next?.href) {
        e.preventDefault();
        window.location.href = next.href;
      }
    }
  });
}
