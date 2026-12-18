// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkMathToComponent from './src/lib/remarkMathToComponent.mjs';
import remarkPunctuationStyle from './src/lib/remarkPunctuationStyle.mjs';
import remarkCjkSpacing from './src/lib/remarkCjkSpacing.mjs';
import remarkCommentBoxLayout from './src/lib/remarkCommentBoxLayout.mjs';
import rehypeMathA11y from './src/lib/rehypeMathA11y.mjs';
import bookAssets from './src/integrations/book-assets.mjs';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import buildReadings from './src/integrations/build-readings.mjs';

/**
 * Vite plugin: strip legacy `.woff` and `.ttf` `@font-face` fallbacks from
 * `@fontsource/*` and `katex` stylesheets so Vite only bundles modern `.woff2`
 * slices (saves ~8.5 MB of dead deployment assets and shrinks CSS significantly).
 */
function stripLegacyFontFormats() {
  return {
    name: 'eb-strip-legacy-font-formats',
    enforce: /** @type {const} */ ('pre'),
    transform(code, id) {
      const normalized = id.replace(/\\/g, '/');
      if (
        !normalized.split('?')[0].endsWith('.css') ||
        (!normalized.includes('/@fontsource/') && !normalized.includes('/katex/'))
      ) {
        return null;
      }
      const cleaned = code
        .replace(/,\s*url\([^)]+\.woff(?:\?[^)]*)?\)\s*format\(['"]woff['"]\)/gi, '')
        .replace(/,\s*url\([^)]+\.ttf(?:\?[^)]*)?\)\s*format\(['"]truetype['"]\)/gi, '');
      return cleaned === code ? null : { code: cleaned, map: null };
    },
  };
}

const selected = process.env.SITE_BOOK?.trim();
const base = process.env.SITE_BOOK_PATH;
if (base && (!selected || !/^\/[a-zA-Z0-9_-]+\/$/.test(base))) {
  throw Error('SITE_BOOK_PATH requires one book and one URL segment, e.g. /4e/');
}
const cover = base || (selected && '/books/' + selected + '/');
const bookRoutes = {
  name: 'book-routes',
  hooks: {
    'astro:config:setup'({ injectRoute }) {
      const prefix = base ? '/[book]' : '/books/[book]';
      for (const file of readdirSync('src/routes/books/pages')) {
        const slug = file.replace(/\.(astro|ts)$/, '');
        injectRoute({
          pattern: slug === 'index' ? prefix : prefix + '/' + slug,
          entrypoint: './src/routes/books/pages/' + file,
        });
      }
    },
  },
};
const books = readdirSync('src/content/books').filter(id => !selected || id === selected);
const extensions = [];
const readings = [];
const loaders = [];
const themes = [];
for (const id of books) {
  const dir = 'src/books/' + id;
  if (existsSync(dir + '/build.mjs')) {
    const { default: options } = await import(pathToFileURL(dir + '/build.mjs').href);
    extensions.push({ id, ...options });
  }
  const extension = async file => existsSync(dir + file) ? import(pathToFileURL(dir + file).href) : undefined;
  const images = await extension('/accessibility/image-alt.mjs');
  const remark = await extension('/publication/remark.mjs');
  if (images || remark) extensions.push({ id, imageAlt: images?.imageAlt, remarkPlugins: remark?.default });
  const css = existsSync(dir + '/theme/theme.css') ? dir + '/theme/theme.css' : dir + '/theme.css';
  if (existsSync(css)) themes.push('import ' + JSON.stringify('/' + css) + ';');
  const module = existsSync(dir + '/accessibility/reading.mjs') ? dir + '/accessibility/reading.mjs' : dir + '/reading.mjs';
  if (existsSync(module)) {
    const rules = await import(pathToFileURL(module).href);
    if (typeof rules.profile !== 'function' || typeof rules.readingContext !== 'function' || !Array.isArray(rules.notes)) {
      throw new Error(module + ' must export profile(), readingContext() and a notes array');
    }
    readings.push(buildReadings(id, rules));
    loaders.push(`${JSON.stringify(id)}: () => import(${JSON.stringify('/' + module)})`);
  }
}

// Only bundle the active books' rules. The reader loads them on demand.
const readerPlugin = {
  name: 'book-readers',
  resolveId(id) { if (id === 'virtual:book-readers' || id === 'virtual:book-themes') return '\0' + id; },
  load(id) {
    if (id === '\0virtual:book-themes') return themes.join('\n');
    if (id === '\0virtual:book-readers') return 'export const readers = {' + loaders.join(',') + '}';
  },
};
const siteUrl = process.env.SITE_URL?.trim() || (selected && extensions[0]?.site) || 'https://example.org';

// https://astro.build/config
export default defineConfig({
  outDir: process.env.EB_PROJECT === '1' ? '../dist' : './dist',
  site: siteUrl,
  publicDir: existsSync('project-public') ? './project-public' : './public',
  prefetch: {
    defaultStrategy: 'hover',
  },
  integrations: [
    bookRoutes,
    bookAssets(selected, base),
    mdx({
      remarkPlugins: [
        ...extensions.flatMap(book => (book.remarkPlugins ?? []).map(plugin => {
          // Run each book's transformations only on its own MDX.
          return function scopedRemark() {
            const [factory, ...args] = Array.isArray(plugin) ? plugin : [plugin];
            const transform = factory.apply(this, args);
            return (tree, file) => {
              if (file.path?.replaceAll('\\', '/').includes('/src/content/books/' + book.id + '/'))
                return transform?.(tree, file);
            };
          };
        })),
        remarkMath,
        remarkPunctuationStyle,
        remarkMathToComponent,
        remarkCjkSpacing,
        remarkCommentBoxLayout,
      ],
      rehypePlugins: [
        [
          rehypeKatex,
          {
            strict: false,
            trust: true,
            throwOnError: false,
          },
        ],
        [rehypeMathA11y, Object.fromEntries(extensions.filter(book => book.imageAlt).map(book => [book.id, book.imageAlt]))],
      ],
    }),
    sitemap({ filter: url => !cover || new URL(url).pathname !== cover }),
    ...readings,
  ],

  vite: {
    resolve: { alias: { '@eb/site': fileURLToPath(new URL('./src/theme.ts', import.meta.url)) } },
    plugins: [readerPlugin, stripLegacyFontFormats(), tailwindcss()],
  },
});
