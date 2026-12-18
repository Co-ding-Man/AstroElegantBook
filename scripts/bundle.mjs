import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';

import './notices.mjs';

const files = ['scripts/notices.mjs','licenses/dependencies.tsv','LICENSE','licenses/katex-fonts.txt','package.json','package-lock.json','astro.config.mjs','tsconfig.json',
  'scripts/project.mjs','scripts/run-site.mjs','scripts/create-book.mjs','scripts/starter.mjs','src/content.config.ts','src/env.d.ts','src/theme.ts','public/favicon.svg',
  'public/third-party-notices.txt','public/robots.txt','public/manifest.webmanifest','public/sw.js'];
function collect(dir) {
  for (const entry of readdirSync(dir, {withFileTypes:true})) {
    const path = dir + '/' + entry.name;
    if (entry.isDirectory()) collect(path);
    else if (entry.isFile() && /\.(astro|css|ts|mjs|js|json)$/.test(path)) files.push(path);
    else throw Error('Unexpected file: ' + path);
  }
}
for (const dir of ['client','components','integrations','layouts','lib','pages','routes','styles']) collect('src/' + dir);
for (const pkg of ['book-core','latex-importer','math-reading']) {
  files.push('packages/' + pkg + '/package.json');
  collect('packages/' + pkg + '/src');
}
const data = execFileSync('tar',['-czf','-','-T','-'], {input:files.sort().join('\n')+'\n', maxBuffer:8*1024*1024});
const sha256 = createHash('sha256').update(data).digest('hex');
const {version} = JSON.parse(readFileSync('package.json','utf8'));
const name = 'framework-v' + version + '-' + sha256.slice(0,12) + '.tgz';
mkdirSync('release',{recursive:true});
writeFileSync('release/' + name,data);
writeFileSync('release/framework.lock.json', JSON.stringify({version,name,sha256},null,2)+'\n');
console.log(name);
