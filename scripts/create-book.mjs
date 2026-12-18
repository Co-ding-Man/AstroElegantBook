import { writeStarter } from './starter.mjs';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [id, title, option, ...extra] = process.argv.slice(2);
if (!id || !/^[a-z][a-z0-9-]*$/.test(id) || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(id) ||
    !title?.trim() || (option !== undefined && option !== '--reading') || extra.length) {
  console.error('用法  npm run create:book -- my-book "我的教材" [--reading]');
  process.exit(1);
}
const content = join('src/content/books', id);
const extensions = join('src/books', id);
for (const dir of [content, extensions, join('public/books',id)]) {
  if (existsSync(dir)) throw Error('已有同名目录，请另选书号  ' + dir);
}
mkdirSync('src/content/books', { recursive: true });
mkdirSync(content);
const config = { id, title: title.trim(), authors: [], theme: id };
writeFileSync(join(content,'book.config.json'), JSON.stringify(config,null,2) + '\n');
writeStarter(content, extensions, option);
console.log('已创建 ' + content + '\n预览  node scripts/run-site.mjs dev ' + id);
