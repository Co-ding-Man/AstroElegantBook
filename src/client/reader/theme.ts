export function applyTheme(theme: string) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('eb-theme', theme);
  } catch {
    // Theme changes still work when storage is disabled.
  }
  window.dispatchEvent(new CustomEvent('eb-theme-change', { detail: theme }));
}
