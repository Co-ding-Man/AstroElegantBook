import { showToast } from './toast';

export function initCopy() {
  async function copyToClipboard(text: string): Promise<boolean> {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fall through to textarea fallback
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  // One-Click Copy LaTeX Source (Display Hover Button + Double-Click Any Formula)
  function extractTexFromMath(mathEl: Element): string | null {
    const ann = mathEl.querySelector('annotation[encoding="application/x-tex"]');
    const raw = ann?.textContent?.trim();
    return raw && raw.length > 0 ? raw : null;
  }

  // Keep control text out of article text extracted by browser read-aloud tools.
  const copyTemplate = document.querySelector<HTMLTemplateElement>('#eb-math-copy-template');
  const copyButton = copyTemplate?.content.querySelector('button');
  document
    .querySelectorAll<HTMLElement>('.eb-prose .eb-katex-display, .eb-prose .katex-display')
    .forEach((box) => {
      // Avoid double-wrapping when `.katex-display` is already inside `.eb-katex-display`
      if (box.classList.contains('katex-display') && box.closest('.eb-katex-display')) return;
      if (!copyButton) return;

      box.classList.add('eb-math-copy-host');
      box.appendChild(copyButton.cloneNode(true));
    });
  document.querySelector('.eb-prose')?.addEventListener('click', async (event) => {
    const btn = (event.target as Element).closest<HTMLButtonElement>('.eb-math-copy-btn');
    const box = btn?.closest('.eb-math-copy-host');
    if (!btn || !box) return;
    event.stopPropagation();
    const tex = extractTexFromMath(box);
    if (tex && await copyToClipboard(`$$${tex}$$`)) {
      btn.classList.add('is-copied');
      showToast('已复制行间公式 LaTeX 源码');
      window.setTimeout(() => btn.classList.remove('is-copied'), 1500);
    }
  });

  // Double-click any inline or display formula to copy its LaTeX source
  document.addEventListener('dblclick', async (e) => {
    const target = e.target as HTMLElement | null;
    const katexEl = target?.closest<HTMLElement>('.katex');
    if (!katexEl) return;
    const tex = extractTexFromMath(katexEl);
    if (!tex) return;
    const isDisplay = Boolean(katexEl.closest('.katex-display, .eb-katex-display'));
    const formatted = isDisplay ? `$$${tex}$$` : `$${tex}$`;
    const ok = await copyToClipboard(formatted);
    if (ok) {
      showToast(isDisplay ? '已复制行间公式 LaTeX 源码' : '已复制行内公式 LaTeX 源码');
    }
  });

  // One-Click Copy Link on Theorem / Exercise `#` Anchor Clicks
  document.addEventListener('click', async (e) => {
    const target = e.target as HTMLElement | null;
    const anchorLink = target?.closest<HTMLAnchorElement>('.eb-env__anchor, .eb-exercise-item__anchor');
    if (!anchorLink) return;
    const hash = anchorLink.getAttribute('href');
    if (!hash || !hash.startsWith('#')) return;
    const fullUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    const ok = await copyToClipboard(fullUrl);
    if (ok) {
      showToast('已复制直达链接');
    }
  });
}
