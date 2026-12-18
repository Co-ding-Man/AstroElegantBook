import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { writeStarter } from './starter.mjs';

const [target, id, title, option, ...extra] = process.argv.slice(2);
if (!target || !id || !/^[a-z][a-z0-9-]*$/.test(id) || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(id) ||
    !title?.trim() || (option !== undefined && option !== '--reading') || extra.length)
  throw Error('npm run create:site -- ../my-site my-book "我的教材" [--reading]');
const root = resolve(target);
mkdirSync(root);
mkdirSync(join(root,'scripts'));
copyFileSync('scripts/framework.mjs',join(root,'scripts/framework.mjs'));
mkdirSync(join(root,'.framework'));
const {name} = JSON.parse(readFileSync('release/framework.lock.json','utf8'));
copyFileSync('release/framework.lock.json',join(root,'framework.lock.json'));
copyFileSync(join('release',name),join(root,'.framework',name));
copyFileSync('scripts/site-template.mjs',join(root,'site.mjs'));
const write = (file,text) => writeFileSync(join(root,file),text+'\n');
const config = (file,value) => write(file,'export default '+JSON.stringify(value,null,2)+';');
config('site.config.ts',{site:'https://example.org', books:['.'], singleBook:id});
config('book.config.ts',{id,metadata:{title:title.trim(),authors:[],theme:id}});
write('README.md',[
  '# '+title.trim(), '',
  '使用 Node.js 24、npm 和 tar。运行 npm run setup 安装框架，再运行 npm run build 和 npm run preview。',
  '编辑 content/ 中的正文和 book.config.ts 中的书目信息。构建结果在 dist/。',
  'site.config.ts 中的 books 列出教材目录。singleBook 填书号时只发布该书，填 null 时发布整个书架。',
  '发布前设置 site。请单独保存 .framework/ 中与 framework.lock.json 对应的压缩包。'
].join('\n'));
write('.gitignore','.framework/\n.runtime/\ndist/\nnode_modules/\n.env*');
write('package.json',JSON.stringify({private:true,type:'module',scripts:{
  setup:'node site.mjs setup',
  check:'node site.mjs check',build:'node site.mjs build',preview:'node site.mjs preview'
}},null,2));
writeStarter(join(root,'content'),join(root,'accessibility'),option);
console.log('已创建 '+root+'，进入该目录执行 npm run setup 和 npm run build');
