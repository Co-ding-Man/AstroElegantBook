import { expect, test } from 'vitest';
import { convertLatexPageToMdx, genericProfile, escapePercentInUrlMacros } from '@eb/latex-importer';
import { createReader } from '@eb/math-reading';
import { pageReadings } from '../src/integrations/build-readings.mjs';
import katex from 'katex';

test('generic importer preserves URL fragments and comments outside URLs', () => {
  expect(genericProfile.id).toBe('generic');
  expect(escapePercentInUrlMacros(String.raw`\url{https://example.org/a%20b} % tail`))
    .toBe(String.raw`\url{https://example.org/a\%20b} % tail`);
});

test('reading output is limited to prose and passes page context', () => {
  const math = katex.renderToString('x+1');
  const rows = pageReadings(math + '<div class="eb-prose">' + math + '</div>',
    'intro', createReader(), (_node: unknown, page: string) => {
      expect(page).toBe('intro');
      return {page};
    });
  expect(rows).toHaveLength(1);
  expect(rows[0][0]).toContain('加');
});

test('source positions stay outside MDX when TeX lines move', () => {
  const plan = {
    pageId:'one', outRelPath:'one.mdx', sourceFile:'one.tex', sourceAbsPath:'/one.tex',
    role:'chapter' as const, order:1, title:'Intro', label:'intro', rawLabels:['intro','alias'],
  };
  const convert = (source: string) => convertLatexPageToMdx({
    source, plan, bookId:'guide', profile:genericProfile, assetsMap:new Map(),
    project:{rootDir:'/', masterFile:'one.tex', meta:{title:'Intro', authors:[], links:[]},
      pages:[plan], macros:new Map(), theoremDefs:new Map(), masterIndexRaw:[]},
  });
  const tex = '\\begin{theorem}{Title}{sample name}\nText\n\\end{theorem}';
  const before = convert(tex);
  const after = convert('% extra line\n'+tex);
  expect(after.fullMdx).toBe(before.fullMdx);
  expect(before.fullMdx).not.toMatch(/sourceLoc|sourceFile|one\.tex/);
  expect(before.frontmatter.rawLabels).toEqual(['alias']);
  expect(before.sourceBlocks[0]).toMatchObject({tag:'Theorem',line:1});
  expect(after.sourceBlocks[0].line).toBe(2);
  expect(before.fullMdx).toContain('rawLabel=');
});
