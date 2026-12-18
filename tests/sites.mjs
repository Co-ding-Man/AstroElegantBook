import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'eb-sites-'));
const cwd = join(root, 'alpha');
delete process.env.SITE_URL;
const npm = task => execFileSync(process.execPath, [process.env.npm_execpath, 'run', task], {cwd, stdio:'inherit'});
const output = path => join(cwd, 'dist', path);
const read = path => readFileSync(output(path), 'utf8');
try {
  for (const id of ['alpha', 'beta']) {
    const dir = join(root,id);
    const args = ['scripts/create-site.mjs', dir, id, id + 'Title'];
    if (id === 'alpha') args.push('--reading');
    execFileSync(process.execPath, args);
    mkdirSync(join(dir,'assets'));
    writeFileSync(join(dir,'assets/map.txt'),id);
  }
  mkdirSync(join(cwd,'publication'));
  writeFileSync(join(cwd,'publication/remark.mjs'),
    "export default [() => tree => { tree.children.push({type:'paragraph',children:[{type:'text',value:'AlphaOnly'}]}); }];");
  mkdirSync(join(cwd,'theme'));
  const example = readFileSync('docs/extensions.md','utf8').split('```astro')[1].split('```')[0].trim();
  writeFileSync(join(cwd,'theme/LandingPage.astro'),example.replace('<h1>', '<h1 data-custom-cover>'));
  mkdirSync(join(cwd,'public'));
  writeFileSync(join(cwd,'public/robots.txt'),'User-agent: *\nDisallow: /draft/\n');
  npm('setup');
  const lock = readFileSync(join(cwd,'framework.lock.json'),'utf8');
  const badLock = join(root,'broken.json');
  const archive = 'broken archive';
  const sha256 = createHash('sha256').update(archive).digest('hex');
  const name = 'framework-' + sha256.slice(0,12) + '.tgz';
  writeFileSync(badLock,JSON.stringify({name,sha256}));
  for (const [body, reason] of [['mismatch',/checksum mismatch/],[archive,/tar -xzf/]]) {
    writeFileSync(join(root,name),body);
    assert.throws(() => execFileSync(process.execPath,['site.mjs','setup',badLock],{cwd,stdio:'pipe'}),
      error => reason.test(String(error.stderr)));
    assert.equal(readFileSync(join(cwd,'framework.lock.json'),'utf8'),lock);
    assert.equal(readFileSync(join(cwd,'.runtime/.framework'),'utf8'),JSON.parse(lock).sha256);
  }
  const failedNpm = join(root,'failed-npm.mjs');
  writeFileSync(failedNpm, "throw Error('simulated npm failure')");
  assert.throws(() => execFileSync(process.execPath,['site.mjs','setup'],{
    cwd,stdio:'pipe',env:{...process.env,npm_execpath:failedNpm}
  }), error => String(error.stderr).includes('simulated npm failure'));
  assert.equal(readFileSync(join(cwd,'framework.lock.json'),'utf8'),lock);
  for (const singleBook of [null,'beta','alpha']) {
    const config = {site:'https://example.org',books:['.','../beta'],singleBook};
    writeFileSync(join(cwd,'site.config.ts'),'export default '+JSON.stringify(config));
    npm('build');
    assert.match(read('robots.txt'), /Disallow: \/draft\//);
    assert.ok(read('robots.txt').includes('Sitemap: https://example.org/sitemap-index.xml'));
    const ids = singleBook ? [singleBook] : ['alpha','beta'];
    assert.deepEqual(readdirSync(output('books')).sort(),ids);
    assert.ok(existsSync(output('pagefind/pagefind-entry.json')));
    for (const id of ['alpha','beta']) {
      assert.equal(read('index.html').includes(id+'Title'),ids.includes(id));
      assert.equal(read('sitemap-0.xml').includes('/books/'+id+'/ch-01/'),ids.includes(id));
      if (!ids.includes(id)) continue;
      const book = 'books/'+id+'/';
      assert.equal(read(book+'index.html').includes('data-custom-cover'),id === 'alpha');
      assert.equal(read(book+'assets/map.txt'),id);
      const html = read(book+'ch-01/index.html');
      assert.equal(html.includes('AlphaOnly'),id === 'alpha');
      assert.equal(html.includes('data-readings='),id === 'alpha');
    }
  }
} finally {
  rmSync(root,{recursive:true,force:true});
}
