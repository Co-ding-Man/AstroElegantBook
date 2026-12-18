import { mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, expect, test, vi } from 'vitest';
import { stageProject } from '../scripts/project.mjs';
import { buildPageRoute, loadBookConfig, loadBookSemanticBundle } from '@eb/book-core';

const roots: string[] = [];
function setup() {
  const cwd = mkdtempSync(join(tmpdir(), 'book-test-'));
  roots.push(cwd);
  const run = (...args: string[]) => spawnSync(process.execPath,
    [resolve('scripts/create-book.mjs'), ...args], { cwd, encoding:'utf8' });
  return {cwd, run, books: join(cwd,'src/content/books')};
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, {recursive:true, force:true});
});

test('a starter has valid references, optional reading and no overwrite', () => {
  const {cwd,run,books} = setup();
  expect(run('odd-sums','平方数','--reading').status).toBe(0);
  const bundle = loadBookSemanticBundle(books,'odd-sums',{mode:'strict'});
  expect(bundle.xref.refs[0].resolved).toBeTruthy();
  expect(existsSync(join(cwd,'src/books/odd-sums/reading.mjs'))).toBe(true);
  const page = join(books,'odd-sums/ch-01/index.mdx');
  writeFileSync(page,'edited');
  expect(run('odd-sums','新书').status).not.toBe(0);
  expect(readFileSync(page,'utf8')).toBe('edited');
});

test('invalid inputs leave no book, mismatched ids fail clearly', () => {
  const {cwd,run,books} = setup();
  expect(run('../outside','书').status).not.toBe(0);
  expect(run('demo','  ').status).not.toBe(0);
  expect(existsSync(books)).toBe(false);
  expect(run('demo','书').status).toBe(0);
  expect(existsSync(join(cwd,'src/books/demo'))).toBe(false);
  writeFileSync(join(books,'demo/book.config.json'), JSON.stringify({id:'other',title:'书'}));
  expect(() => loadBookConfig(books,'demo')).toThrow('expected id "demo"');
});

test('a custom route applies only to the selected book', () => {
  try {
    vi.stubEnv('SITE_BOOK', 'guide');
    vi.stubEnv('SITE_BOOK_PATH', '/2e/');
    expect(buildPageRoute('guide', 'index')).toBe('/2e/');
    expect(buildPageRoute('guide', 'ch-01/index')).toBe('/2e/ch-01/');
    expect(buildPageRoute('other', 'intro')).toBe('/books/other/intro/');
  } finally {
    vi.unstubAllEnvs();
  }
});

test('standalone staging isolates generated copies and maps edition assets', () => {
  const { cwd } = setup();
  const runtime = join(cwd, '.runtime');
  const config = {id: 'guide', base: '/2e/', metadata: { title: 'Guide' }};
  expect(() => stageProject(cwd, runtime, config)).toThrow(/installed framework/);
  for (const dir of ['content', 'theme', 'assets', '.runtime/public']) {
    mkdirSync(join(cwd, dir), { recursive: true });
  }
  writeFileSync(join(runtime, '.framework'), 'installed');
  writeFileSync(join(cwd, 'theme/LandingPage.astro'), 'cover');
  writeFileSync(join(cwd, 'assets/map.svg'), 'map');
  stageProject(cwd, runtime, config);
  const staged = join(runtime, 'src/books/guide/theme/LandingPage.astro');
  expect(readFileSync(staged, 'utf8')).toBe('cover');
  expect(readFileSync(join(runtime, 'project-public/2e/assets/map.svg'), 'utf8')).toBe('map');
  writeFileSync(staged, 'edited copy');
  stageProject(cwd, runtime, config);
  expect(readFileSync(staged, 'utf8')).toBe('cover');
  expect(() => stageProject(cwd, runtime, {...config, base: '/../'})).toThrow(/Invalid/);
  mkdirSync(join(cwd,'public/books'),{recursive:true});
  expect(() => stageProject(cwd, runtime, config)).toThrow(/public\/books/);
});
