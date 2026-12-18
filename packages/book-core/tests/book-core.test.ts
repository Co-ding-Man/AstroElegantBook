import { describe, expect, it } from 'vitest';
import {
  BookConfigSchema,
  DEFAULT_MDX_COUNTER_POLICY,
  SHARED_COUNTER_POLICY,
  buildBookManifest,
  buildBookSemanticBundle,
  normalizeLabelId,
  scanMdxPageAst,
} from '../src/index.js';

describe('book-core manifest & natural ordering', () => {
  it('orders frontmatter, chapters, natural sections (1A, 1B, 2.1, 2.10), and backmatter deterministically', () => {
    const config = BookConfigSchema.parse({
      id: 'demo',
      title: 'Demo Book',
      authors: ['Author'],
      sourceMode: 'mdx',
      counterPolicy: DEFAULT_MDX_COUNTER_POLICY,
    });

    const manifest = buildBookManifest(config, [
      { pageId: 'ch-02/2-10', frontmatter: { title: '2.10', chapter: 2, section: '2.10' } },
      { pageId: 'ch-01/1b', frontmatter: { title: '1B', chapter: 1, section: '1B' } },
      { pageId: 'preface', frontmatter: { title: '前言', role: 'frontmatter' } },
      { pageId: 'ch-02/2-1', frontmatter: { title: '2.1', chapter: 2, section: '2.1' } },
      { pageId: 'ch-01/index', frontmatter: { title: '第一章', role: 'chapter', chapter: 1 } },
      { pageId: 'ch-01/1a', frontmatter: { title: '1A', chapter: 1, section: '1A' } },
      { pageId: 'credits', frontmatter: { title: '版权', role: 'backmatter' } },
    ]);

    expect(manifest.pages.map((p) => p.pageId)).toEqual([
      'preface',
      'ch-01/index',
      'ch-01/1a',
      'ch-01/1b',
      'ch-02/2-1',
      'ch-02/2-10',
      'credits',
    ]);
    expect(manifest.byPageId['ch-01/1a'].prevPageId).toBe('ch-01/index');
    expect(manifest.byPageId['ch-01/1a'].nextPageId).toBe('ch-01/1b');
  });
});

describe('book-core remark-mdx AST scanner', () => {
  it('ignores fenced code blocks and extracts slot="title" and attributes accurately', () => {
    const mdx = `
\`\`\`mdx
<Theorem id="fake:in-code" title="Not Real">ignored</Theorem>
\`\`\`

<Definition id="def:complex">
  <Fragment slot="title">复数 $\\mathbf{C}$</Fragment>
  内容
</Definition>

<Theorem id="thm:complex number" title="复数的算术性质">
  正文引用 <Ref target="def:complex" />
</Theorem>
`;
    const scan = scanMdxPageAst(mdx);
    expect(scan.envs).toHaveLength(2);
    expect(scan.envs[0].id).toBe('def:complex');
    expect(scan.envs[0].title).toContain('复数');
    expect(scan.envs[1].id).toBe('thm:complex number');
    expect(scan.refs).toHaveLength(1);
    expect(scan.refs[0].target).toBe('def:complex');
  });
});

describe('book-core shared counter & cross-page references', () => {
  it('shares counter across definition, equation, theorem, example across multi-page chapters and resolves forward/spaced refs', () => {
    const config = BookConfigSchema.parse({
      id: 'sample-guide',
      title: '示例书',
      authors: ['Example Author'],
      sourceMode: 'latex-imported',
      counterPolicy: SHARED_COUNTER_POLICY,
    });

    const manifest = buildBookManifest(config, [
      { pageId: 'ch-01/index', frontmatter: { title: '向量空间', role: 'chapter', chapter: 1, label: 'cp1', order: 10 } },
      { pageId: 'ch-01/1a', frontmatter: { title: 'Rn 和 Cn', role: 'section', chapter: 1, section: '1A', label: '1Aref', order: 11 } },
      { pageId: 'ch-01/1b', frontmatter: { title: '向量空间的定义', role: 'section', chapter: 1, section: '1B', label: '1Bref', order: 12 } },
      { pageId: 'ch-01/ex-1c', frontmatter: { title: '习题 1C', role: 'exercises', chapter: 1, section: '1C', order: 13 } },
      { pageId: 'ch-02/2a', frontmatter: { title: '张成空间', role: 'section', chapter: 2, section: '2A', order: 21 } },
    ]);

    const bodies: Record<string, string> = {
      'ch-01/index': '引言，见 <Ref target="thm:complex number" /> 与习题 <Ref target="item:ex_1c_13" />。',
      'ch-01/1a': `
<Definition id="def:complex" title="复数">...</Definition>
<Equation id="eq:i2" numbered>$$i^2 = -1$$</Equation>
<Theorem id="thm:complex number" title="复数算术">...</Theorem>
<Proof>不参与编号</Proof>
<Example id="exa:mult" title="乘法">...</Example>
<IndexMark term="复数（complex number）" group="main" />
<IndexMark term="C" display="$\\mathbf{C}$" group="symbol" />
`,
      'ch-01/1b': `
<Definition id="def:vs" title="向量空间">延续第 1 章编号，应为 1.5</Definition>
`,
      'ch-01/ex-1c': `
<ProblemSet section="1C">
  <ExerciseItem id="item:ex_1c_13" number="13">验证 1+1 != 0</ExerciseItem>
</ProblemSet>
`,
      'ch-02/2a': `
<Theorem id="thm:span" title="张成">第 2 章重置为 2.1，引用 <Ref target="cp1" /> 与 <Ref target="eq:i2" /></Theorem>
`,
    };

    const bundle = buildBookSemanticBundle(manifest, bodies, { mode: 'strict' });

    expect(bundle.xref.byKey['def:complex'].number).toBe('1.1');
    expect(bundle.xref.byKey['eq:i2'].number).toBe('1.2');
    expect(bundle.xref.byKey['thm:complex number'].number).toBe('1.3');
    expect(bundle.xref.byKey[normalizeLabelId('thm:complex number')].number).toBe('1.3');
    expect(bundle.xref.byKey['exa:mult'].number).toBe('1.4');
    expect(bundle.xref.byKey['def:vs'].number).toBe('1.5');
    expect(bundle.xref.byKey['thm:span'].number).toBe('2.1');
    expect(bundle.xref.byKey['cp1'].number).toBe('1');
    expect(bundle.xref.byKey['item:ex_1c_13'].number).toBe('13');

    // Proof has no number
    const proofTarget = bundle.xref.byPage['ch-01/1a'].find((t) => t.kind === 'proof');
    expect(proofTarget?.number).toBeUndefined();

    // All cross-page & forward refs resolved
    expect(bundle.xref.refs.every((r) => Boolean(r.resolved))).toBe(true);

    // Indices aggregated
    expect(bundle.indices.main).toHaveLength(1);
    expect(bundle.indices.symbol).toHaveLength(1);
    expect(bundle.diagnostics).toHaveLength(0);
  });

  it('supports manual number override and warns on unresolved refs in warn mode', () => {
    const config = BookConfigSchema.parse({
      id: 'mdx-book',
      title: 'Handwritten Book',
      authors: ['Me'],
      sourceMode: 'mdx',
      counterPolicy: DEFAULT_MDX_COUNTER_POLICY,
    });
    const manifest = buildBookManifest(config, [
      { pageId: 'ch-01/s1', frontmatter: { title: 'S1', chapter: 1, section: '1.1' } },
    ]);
    const bundle = buildBookSemanticBundle(manifest, {
      'ch-01/s1': `
<Theorem id="thm:manual" number="A.1" title="手工编号">...</Theorem>
<Theorem id="thm:auto" title="自动编号">引用 <Ref target="missing:id" /></Theorem>
`,
    });
    expect(bundle.xref.byKey['thm:manual'].number).toBe('A.1');
    expect(bundle.xref.byKey['thm:auto'].number).toBe('1.1');
    expect(bundle.diagnostics.some((d) => d.code === 'UNRESOLVED_REF')).toBe(true);
  });
});
