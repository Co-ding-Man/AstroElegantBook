import { showToast } from './toast';

export function initProofs() {
  const root = document.documentElement;
  // Collapsible Proofs & Self-Test Default-Collapse Mode
  function setProofCollapsed(proofEl: HTMLElement, collapsed: boolean) {
    proofEl.dataset.collapsed = collapsed ? 'true' : 'false';
    const btn = proofEl.querySelector<HTMLButtonElement>('[data-proof-toggle]');
    if (btn) {
      btn.setAttribute('aria-expanded', String(!collapsed));
      btn.setAttribute('aria-label', collapsed ? '展开证明' : '折叠证明');
    }
  }

  function applyGlobalProofCollapse(collapsed: boolean) {
    document.querySelectorAll<HTMLElement>('.eb-env--proof').forEach((el) => {
      // Do not collapse proofs inside live hover/transclusion preview cards
      if (el.closest('.eb-ref-popover, .eb-transclude-card')) return;
      setProofCollapsed(el, collapsed);
    });
  }

  if (root.dataset.collapseProofs === 'true') {
    applyGlobalProofCollapse(true);
  }

  window.addEventListener('eb-collapse-proofs-change', (e) => {
    const collapsed = Boolean((e as CustomEvent).detail);
    applyGlobalProofCollapse(collapsed);
    showToast(collapsed ? '已开启自测模式：证明默认折叠' : '已展开全部证明');
  });

  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const toggleBtn = target?.closest<HTMLButtonElement>('[data-proof-toggle]');
    if (toggleBtn) {
      const proofEl = toggleBtn.closest<HTMLElement>('.eb-env--proof');
      if (proofEl) {
        const isCollapsed = proofEl.dataset.collapsed === 'true';
        setProofCollapsed(proofEl, !isCollapsed);
      }
      return;
    }

    // Clicking anywhere on a collapsed proof header (except its `#` anchor) also expands it effortlessly
    const proofHeader = target?.closest<HTMLElement>('.eb-proof__header');
    if (proofHeader && !target?.closest('a')) {
      const proofEl = proofHeader.closest<HTMLElement>('.eb-env--proof');
      if (proofEl && proofEl.dataset.collapsed === 'true') {
        setProofCollapsed(proofEl, false);
      }
    }
  });
}
