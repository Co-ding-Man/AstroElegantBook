import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const text = path => readFileSync(path,'utf8').replaceAll('\r\n','\n').trim();
const lock = JSON.parse(text('package-lock.json')).packages;
const rows = ['path\tversion\tlicense\tevidence'];
for (const [path, item] of Object.entries(lock)) {
  if (!path.startsWith('node_modules/') || item.link) continue;
  let license = item.license;
  if (!license && path === 'node_modules/format' && item.version === '0.2.2') {
    license = JSON.parse(text(path + '/package.json')).licenses[0].type;
  }
  if (!license) throw Error('Review missing license in ' + path);
  rows.push([path,item.version,license,item.license ? 'lock' : 'package.json licenses'].join('\t'));
}
const sections = ['Third-party notices for the website / 网页第三方声明\nThese notices apply only to the listed components.'];
function add(pkg, file, credit = '') {
  const root = 'node_modules/' + pkg;
  const {version} = lock[root];
  if (JSON.parse(text(root + '/package.json')).version !== version) throw Error('Run npm ci for ' + pkg);
  sections.push([pkg + ' ' + version + ' / ' + file, credit, text(root + '/' + file)].filter(Boolean).join('\n\n'));
}
add('astro','LICENSE');
add('tailwindcss','LICENSE');
add('vite','LICENSE.md');
add('pagefind','LICENSE/LICENSE');
add('pagefind','LICENSE/LICENSE-vscode-ripgrep');
add('katex','LICENSE');
add('@fontsource/noto-serif-sc','LICENSE','(c) 2017-2024 Adobe (http://www.adobe.com/).');
add('@fontsource/jetbrains-mono','LICENSE');
add('lxgw-wenkai-screen-webfont','LICENSE');
add('lxgw-wenkai-screen-webfont','OFL.txt',
  'Copyright 2021 LXGW (https://github.com/lxgw/LxgwWenKai)\nCopyright 2020 The Klee Project Authors (https://github.com/fontworks-fonts/Klee)');
if (lock['node_modules/katex'].version !== '0.16.47') throw Error('Review KaTeX font credits after update');
sections.push(text('licenses/katex-fonts.txt'));
add('@lucide/astro','LICENSE');
const update = process.argv.includes('--write');
function verify(path,data) {
  if (update) writeFileSync(path, data.trim()+'\n');
  else if (text(path) !== data.trim()) throw Error('Review changes to ' + path + ' and run npm run notices:update');
}
verify('licenses/dependencies.tsv',rows.join('\n'));
sections.push('AstroElegantBook / Framework code only\n\n' + text('LICENSE'));
const notices = sections.join('\n\n----------------------------------------\n\n').replace(/[ \t]+$/gm, '');
verify('public/third-party-notices.txt',notices);
if (process.argv.includes('--dist') && text((process.env.EB_PROJECT === '1' ? '../' : '') + 'dist/third-party-notices.txt') !== notices)
  throw Error('Missing or stale notices in dist');
console.log(rows.length - 1, 'lock entries checked');
