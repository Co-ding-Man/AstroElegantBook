import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { stageBookAssets } from '../src/integrations/book-assets.mjs';

test('single-book staging keeps shared files and only the selected book, even without assets', () => {
  const root = mkdtempSync(join(tmpdir(), 'book-assets-test-'));
  try {
    const source = join(root, 'public');
    for (const id of ['guide', 'guide-two']) {
      mkdirSync(join(source, 'books', id), { recursive: true });
      writeFileSync(join(source, 'books', id, 'cover.svg'), id);
    }
    writeFileSync(join(source, 'sw.js'), '');
    for (const id of ['guide', 'text-only']) {
      const out = join(root, id);
      stageBookAssets(source, out, id);
      expect(readdirSync(out).sort()).toEqual(['books', 'sw.js']);
      expect(readdirSync(join(out, 'books'))).toEqual(id === 'guide' ? [id] : []);
    }
    expect(readdirSync(join(source, 'books')).sort()).toEqual(['guide', 'guide-two']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
