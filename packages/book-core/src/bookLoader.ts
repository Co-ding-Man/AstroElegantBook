import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { BookConfigSchema, BookPageFrontmatterSchema, DEFAULT_MDX_COUNTER_POLICY } from './schema.js';
import { buildBookManifest } from './manifest.js';
import { buildBookSemanticBundle } from './counter.js';
import type { BookConfig, BookPageInput, BookSemanticBundle } from './types.js';

function walkMdxFiles(dir: string, baseDir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkMdxFiles(full, baseDir, out);
    } else if (entry.isFile() && /\.(mdx?|MDX?)$/.test(entry.name)) {
      out.push(path.relative(baseDir, full));
    }
  }
  return out;
}

const bundleCache = new Map<string, BookSemanticBundle>();

export function clearBookBundleCache(bookId?: string): void {
  if (bookId) {
    for (const k of bundleCache.keys()) {
      if (k.endsWith(`::${bookId}`)) bundleCache.delete(k);
    }
  } else {
    bundleCache.clear();
  }
}

export function listBookIds(booksRootDir: string): string[] {
  if (!fs.existsSync(booksRootDir)) return [];
  return fs
    .readdirSync(booksRootDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(booksRootDir, d.name, 'book.config.json')))
    .map((d) => d.name)
    .sort();
}

export function loadBookConfig(booksRootDir: string, bookId: string): BookConfig {
  const cfgPath = path.join(booksRootDir, bookId, 'book.config.json');
  if (fs.existsSync(cfgPath)) {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    const config = BookConfigSchema.parse({ id: bookId, ...raw });
    if (config.id !== bookId) throw new Error(`${cfgPath}: expected id "${bookId}", got "${config.id}"`);
    return config;
  }
  return BookConfigSchema.parse({
    id: bookId,
    title: bookId,
    authors: [],
    sourceMode: 'mdx',
    counterPolicy: DEFAULT_MDX_COUNTER_POLICY,
  });
}

export function loadBookSemanticBundle(
  booksRootDir: string,
  bookId: string,
  options?: { forceReload?: boolean; mode?: 'warn' | 'strict' },
): BookSemanticBundle {
  const cacheKey = `${path.resolve(booksRootDir)}::${bookId}`;
  if (!options?.forceReload && bundleCache.has(cacheKey)) {
    return bundleCache.get(cacheKey)!;
  }

  const bookDir = path.join(booksRootDir, bookId);
  const config = loadBookConfig(booksRootDir, bookId);
  const relFiles = walkMdxFiles(bookDir, bookDir);

  const inputs: BookPageInput[] = [];
  const bodies: Record<string, string> = {};

  for (const rel of relFiles) {
    const abs = path.join(bookDir, rel);
    const raw = fs.readFileSync(abs, 'utf8');
    const parsed = matter(raw);
    const pageId = rel
      .replace(/\\/g, '/')
      .replace(/\.(mdx?|MDX?)$/, '');

    const fm = BookPageFrontmatterSchema.parse({
      title: parsed.data.title ?? pageId,
      ...parsed.data,
      book: parsed.data.book ?? bookId,
    });

    inputs.push({ pageId, frontmatter: fm, body: parsed.content });
    bodies[pageId] = parsed.content;
  }

  const manifest = buildBookManifest(config, inputs);
  const bundle = buildBookSemanticBundle(manifest, bodies, { mode: options?.mode });
  bundleCache.set(cacheKey, bundle);
  return bundle;
}
