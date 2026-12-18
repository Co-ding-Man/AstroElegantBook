import { readFileSync, writeFileSync, cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function stageBookAssets(source, destination, bookId) {
  cpSync(source, destination, {
    recursive: true,
    filter(path) {
      const [folder, book] = relative(source, path).split(sep);
      return folder !== 'books' || !book || book === bookId;
    },
  });
}

// Give Astro a filtered public directory before Vite copies any assets.
export default function bookAssets(bookId, base) {
  let staging;
  function cleanup() {
    if (staging) rmSync(staging, { recursive: true, force: true });
    staging = undefined;
  }
  return {
    name: 'book-assets',
    hooks: {
      'astro:config:setup'({ command, config, updateConfig }) {
        if (!['build', 'dev'].includes(command)) return;
        const books = fileURLToPath(new URL('src/content/books/', config.root));
        if (bookId && (!readdirSync(books).includes(bookId) || !existsSync(join(books, bookId, 'book.config.json')))) {
          throw new Error(`Unknown SITE_BOOK: ${bookId}`);
        }
        if (command !== 'build') return;
        staging = mkdtempSync(join(tmpdir(), 'eb-public-'));
        process.once('exit', cleanup);
        const source = fileURLToPath(config.publicDir);
        if (bookId) stageBookAssets(source, staging, bookId);
        else cpSync(source, staging, {recursive:true});
        const robots = join(staging, 'robots.txt');
        const rules = existsSync(robots) ? readFileSync(robots, 'utf8') : 'User-agent: *\nAllow: /\n';
        if (!/^\s*Sitemap:/im.test(rules)) {
          writeFileSync(robots, rules.trimEnd() + '\n\nSitemap: ' + new URL('/sitemap-index.xml', config.site).href + '\n');
        }
        updateConfig({ publicDir: pathToFileURL(staging + sep).href });
        if (!bookId) return;
        const configFile = join(books, bookId, 'book.config.json');
        const { title } = JSON.parse(readFileSync(configFile, 'utf8'));
        const manifest = join(staging, 'manifest.webmanifest');
        const custom = join(books, '../../books', bookId, 'manifest.webmanifest');
        if (existsSync(custom)) cpSync(custom, manifest);
        else writeFileSync(manifest, JSON.stringify({ name: title, start_url: '/', display: 'standalone' }));
      },
      'astro:build:done'({ dir }) {
        if (!staging) return;
        cleanup();
        process.off('exit', cleanup);
        if (!bookId) return;
        if (base) {
          if (!existsSync(new URL(base.slice(1) + 'index.html', dir)) || existsSync(new URL('books/', dir))) {
            throw Error('Expected only the configured book route ' + base);
          }
          return;
        }
        const output = readdirSync(new URL('books/', dir));
        if (output.length !== 1 || output[0] !== bookId) {
          throw new Error(`Expected only books/${bookId}, found: ${output.join(', ')}`);
        }
      },
    },
  };
}
