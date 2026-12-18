import { readFileSync } from 'node:fs';

// Keep dependency-specific file paths within the framework.
export function websiteNotices() {
  return [
    ['Astro', 'astro/LICENSE'],
    ['Tailwind CSS', 'tailwindcss/LICENSE'],
    ['KaTeX', 'katex/LICENSE'],
    ['Pagefind', 'pagefind/LICENSE/LICENSE'],
    ['vscode-ripgrep', 'pagefind/LICENSE/LICENSE-vscode-ripgrep'],
    ['Noto Serif SC', '@fontsource/noto-serif-sc/LICENSE'],
    ['JetBrains Mono', '@fontsource/jetbrains-mono/LICENSE'],
    ['霞鹜文楷屏幕版 · 字体', 'lxgw-wenkai-screen-webfont/OFL.txt'],
    ['霞鹜文楷屏幕版 · 网页封装', 'lxgw-wenkai-screen-webfont/LICENSE'],
  ].map(([name, path]) => ({ name, text: readFileSync('node_modules/' + path, 'utf8') }));
}
