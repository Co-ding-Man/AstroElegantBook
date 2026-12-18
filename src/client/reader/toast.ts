const toastEl = document.getElementById('eb-toast');
let toastTimer: number | null = null;
export function showToast(message: string) {
  if (!toastEl) return;
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastEl.textContent = message;
  toastEl.hidden = false;
  toastEl.classList.add('is-visible');
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('is-visible');
    window.setTimeout(() => {
      if (!toastEl.classList.contains('is-visible')) {
        toastEl.hidden = true;
      }
    }, 180);
  }, 2100);
}
