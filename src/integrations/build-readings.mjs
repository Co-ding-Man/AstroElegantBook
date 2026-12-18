import { attr, content, createReader } from '@eb/math-reading';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';

function* elements(node) {
  if (node.tagName) yield node;
  for (const child of node.childNodes ?? []) yield* elements(child);
}

// Preserve document order and omit the second string when both modes agree.
export function pageReadings(html, page, reader, readingContext) {
  const prose = first(elements(parse(html)),n => attr(n,'class')?.split(/\s+/).includes('eb-prose'));
  if (!prose) throw Error('Missing article on '+page);
  const rows = [];
  for (const node of elements(prose)) {
    if (!attr(node,'class')?.split(/\s+/).includes('katex')) continue;
    const math = first(elements(node),n => n.tagName === 'semantics');
    const expression = math.childNodes.find(n => n.tagName && n.tagName !== 'annotation');
    const tex = content(math.childNodes.find(n => n.tagName === 'annotation'));
    const {text,brief} = reader.read(expression,tex,readingContext(node,page));
    rows.push(text === brief ? [text] : [text,brief]);
  }
  return rows;
}

function first(nodes, predicate) {
  for (const node of nodes) if (predicate(node)) return node;
}

export default function buildReadings(bookId, { profile, readingContext, notes }) {
  return {
    name:bookId + '-math-readings',
    hooks:{
      'astro:build:done': ({dir,pages,logger}) => {
        const start = performance.now();
        const prefix = process.env.SITE_BOOK_PATH?.slice(1) ?? 'books/' + bookId + '/';
        const reader = createReader(profile,notes);
        let count = 0, bytes = 0, files = 0;
        for (const {pathname} of pages) {
          if (!pathname.startsWith(prefix) || !pathname.endsWith('/')) continue;
          const folder = join(fileURLToPath(dir),pathname);
          const file = join(folder,'index.html');
          const html = readFileSync(file,'utf8');
          const marker = /<div\b[^>]*\bid="math-reading"[^>]*\bdata-page="([^"]+)"/;
          const match = marker.exec(html);
          if (!match) continue;
          const page = match[1].replace('/index','').split('/').at(-1);
          const rows = pageReadings(html,page,reader,readingContext);
          if (!rows.length) continue;
          const json = JSON.stringify(rows);
          const hash = createHash('sha256').update(json).digest('hex').slice(0,16);
          const name = 'readings-'+hash+'.json';
          writeFileSync(join(folder,name),json);
          // Do not serialize the entire page again or change KaTeX markup.
          writeFileSync(file,html.replace(marker,'$& data-readings="'+name+'"'));
          count += rows.length;
          bytes += Buffer.byteLength(json);
          files++;
        }
        if (files) reader.finish();
        logger.info(`${count} readings, ${files} files, ${bytes} bytes, ${Math.round(performance.now()-start)} ms`);
      },
    },
  };
}
