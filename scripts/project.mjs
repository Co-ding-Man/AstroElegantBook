import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
// Materialize a standalone author project inside an isolated framework installation.
// The caller supplies the project root. Only generated staging paths are replaced.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export function stageProject(root, runtime, config) {
  stageSite(root, runtime, [{root, config}], config.id);
}

export function stageSite(root, runtime, projects, singleBook) {
  if (resolve(runtime) !== resolve(root, '.runtime') || !existsSync(join(runtime,'.framework')))
    throw Error('Expected an installed framework under .runtime');
  if (singleBook !== null && !singleBook) throw Error('Set singleBook to a book id or null');
  const ids = new Set();
  for (const {config: {id, base}} of projects) {
    if (!/^[a-z][a-z0-9-]*$/.test(id ?? '') || (base !== undefined && !/^\/[a-zA-Z0-9_-]+\/$/.test(base)))
      throw Error('Invalid book id or base');
    if (ids.has(id)) throw Error('Duplicate book id: ' + id);
    ids.add(id);
  }
  const active = projects.filter(({config}) => !singleBook || config.id === singleBook);
  if (!active.length) throw Error('No matching books in site configuration');
  if (!singleBook && active.some(({config}) => config.base))
    throw Error('Custom edition paths require single-book mode. Use /books/<id>/ for shared books.');
  const shared = join(root,'public');
  if (existsSync(join(shared,'books')))
    throw Error('Move public/books into the corresponding assets directories before building');
  const publicDir = join(runtime,'project-public');
  for (const dir of [join(runtime,'src/content/books'), join(runtime,'src/books'), publicDir]) {
    rmSync(dir,{recursive:true,force:true});
    mkdirSync(dir,{recursive:true});
  }
  cpSync(join(runtime,'public'),publicDir,{recursive:true});
  if (existsSync(shared)) cpSync(shared,publicDir,{recursive:true});
  for (const project of active) stageBook(project.root, runtime, publicDir, project.config);
  if (singleBook && existsSync(join(shared,'manifest.webmanifest'))) {
    cpSync(join(shared,'manifest.webmanifest'),join(runtime,'src/books',singleBook,'manifest.webmanifest'));
  }
  return {SITE_BOOK: singleBook || '', SITE_BOOK_PATH: singleBook ? active[0].config.base : undefined};
}

function stageBook(root, runtime, publicDir, config) {
  const {id, base = '/books/' + id + '/', content = 'content', assets = 'assets'} = config;
  const book = join(runtime,'src/content/books',id);
  const ext = join(runtime,'src/books',id);
  mkdirSync(ext,{recursive:true});
  const copy = (from, to) => cpSync(join(root,from),to,{recursive:true});
  copy(content,book);
  if (!existsSync(join(book,'book.config.json'))) {
    writeFileSync(join(book,'book.config.json'),JSON.stringify({ ...config.metadata, id }));
  }
  if (existsSync(join(root,'import-lock.json'))) copy('import-lock.json',join(book,'import-lock.json'));
  for (const name of ['theme','accessibility','publication']) {
    if (existsSync(join(root,name))) copy(name,join(ext,name));
  }
  writeFileSync(join(ext,'render.json'),JSON.stringify({ compactHeaders: !!config.compactHeaders }));
  if (existsSync(join(root,assets))) copy(assets,join(publicDir,base.slice(1),'assets'));
}

export async function prepareSite(site) {
  const url = new URL(process.env.SITE_URL?.trim() || site.site);
  if (!['http:', 'https:'].includes(url.protocol) || url.href !== url.origin + '/')
    throw Error('Expected a site root such as https://example.org/');
  const projects = await Promise.all(site.books.map(async dir => ({
    root:resolve(dir), config:(await import(pathToFileURL(resolve(dir,'book.config.ts')).href)).default
  })));
  const mode = stageSite(process.cwd(),resolve(".runtime"),projects,site.singleBook);
  const env = {...process.env,...mode,EB_PROJECT:'1',SITE_URL:url.origin};
  const run = (...args) => execFileSync(process.execPath,args,{cwd:'.runtime',env,stdio:'inherit'});
  const latex = (...args) => run('--import','tsx','packages/latex-importer/src/cli.ts',...args);
  const playwright = (...args) => run('node_modules/@playwright/test/cli.js','test',...args);
  return {run,env,latex,playwright};
}

export function runSite(run, command, args) {
  if (!['check','preview','build'].includes(command)) throw Error('Unknown command');
  run('node_modules/astro/bin/astro.mjs',command,...args);
  if (command === 'build') {
    run('node_modules/pagefind/lib/runner/bin.cjs','--site','../dist');
    run('scripts/notices.mjs','--dist');
  }
}
