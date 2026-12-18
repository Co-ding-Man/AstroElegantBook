import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMath from 'remark-math';
import remarkMdx from 'remark-mdx';
import { visit } from 'unist-util-visit';
import type { MathEnvKind } from './types.js';

export interface ScannedMathEnv {
  kind: MathEnvKind;
  id?: string;
  rawLabel?: string;
  number?: string;
  autoNumber?: boolean;
  numbered?: boolean;
  title?: string;
  indexInPage: number;
  line?: number;
}

export interface ScannedExerciseItem {
  id?: string;
  rawLabel?: string;
  number?: string;
  section?: string;
  indexInSet: number;
  line?: number;
}

export interface ScannedRef {
  target: string;
  variant?: string;
  line?: number;
}

export interface ScannedIndexMark {
  term: string;
  subterm?: string;
  display?: string;
  sortKey?: string;
  group: 'main' | 'symbol';
  see?: string;
  id?: string;
  line?: number;
}

export interface ScannedFloat {
  kind: 'table' | 'figure';
  id?: string;
  rawLabel?: string;
  caption?: string;
  indexInPage: number;
  line?: number;
}

export interface PageAstScanResult {
  envs: ScannedMathEnv[];
  exercises: ScannedExerciseItem[];
  floats: ScannedFloat[];
  refs: ScannedRef[];
  indices: ScannedIndexMark[];
}

const TAG_TO_MATH_KIND: Record<string, MathEnvKind> = {
  Definition: 'definition',
  Theorem: 'theorem',
  Lemma: 'lemma',
  Proposition: 'proposition',
  Corollary: 'corollary',
  Axiom: 'axiom',
  Postulate: 'postulate',
  Notation: 'notation',
  Example: 'example',
  Proof: 'proof',
  Remark: 'remark',
  Hint: 'hint',
  SpecialAssumption: 'special',
  StepBox: 'stepbox',
  Equation: 'equation',
};

interface MdxJsxAttribute {
  type: 'mdxJsxAttribute' | 'mdxJsxExpressionAttribute';
  name?: string;
  value?: string | { type: string; value: string } | null;
}

interface MdxJsxNode {
  type: 'mdxJsxFlowElement' | 'mdxJsxTextElement';
  name: string | null;
  attributes?: MdxJsxAttribute[];
  children?: any[];
  position?: { start?: { line?: number } };
}

function getAttrString(node: MdxJsxNode, attrName: string): string | undefined {
  const attr = node.attributes?.find(
    (a) => a.type === 'mdxJsxAttribute' && a.name === attrName,
  );
  if (!attr) return undefined;
  if (typeof attr.value === 'string') return attr.value;
  if (attr.value && typeof attr.value === 'object' && typeof attr.value.value === 'string') {
    const raw = attr.value.value.trim();
    const quoted = raw.match(/^(['"`])([\s\S]*)\1$/);
    if (quoted) return quoted[2];
    return raw;
  }
  return undefined;
}

function getAttrBoolean(node: MdxJsxNode, attrName: string): boolean | undefined {
  const attr = node.attributes?.find(
    (a) => a.type === 'mdxJsxAttribute' && a.name === attrName,
  );
  if (!attr) return undefined;
  if (attr.value === null || attr.value === undefined) return true; // shorthand e.g. <Equation numbered />
  if (typeof attr.value === 'string') {
    if (attr.value === 'true') return true;
    if (attr.value === 'false') return false;
  }
  if (typeof attr.value === 'object' && typeof attr.value.value === 'string') {
    const v = attr.value.value.trim();
    if (v === 'true') return true;
    if (v === 'false') return false;
  }
  return undefined;
}

function extractPlainText(nodes: any[] | undefined): string {
  if (!nodes || nodes.length === 0) return '';
  let out = '';
  for (const n of nodes) {
    if (typeof n.value === 'string') {
      out += n.type === 'inlineMath' ? `$${n.value}$` : n.value;
    } else if (Array.isArray(n.children)) {
      out += extractPlainText(n.children);
    }
  }
  return out.trim();
}

function extractSlotText(node: MdxJsxNode, slotName: string): string | undefined {
  const walk = (children: any[] | undefined): string | undefined => {
    if (!Array.isArray(children)) return undefined;
    for (const child of children) {
      if (child.type === 'mdxJsxFlowElement' || child.type === 'mdxJsxTextElement') {
        if (getAttrString(child, 'slot') === slotName) {
          const txt = extractPlainText(child.children);
          if (txt) return txt;
        }
        if (child.name && child.name in TAG_TO_MATH_KIND) {
          continue; // don't descend into nested math environments
        }
      }
      if (Array.isArray(child.children)) {
        const found = walk(child.children);
        if (found) return found;
      }
    }
    return undefined;
  };
  return walk(node.children);
}

function extractTitleFromSlot(node: MdxJsxNode): string | undefined {
  return extractSlotText(node, 'title');
}

function extractCaptionParagraphText(node: MdxJsxNode): string | undefined {
  const walk = (children: any[] | undefined): string | undefined => {
    if (!Array.isArray(children)) return undefined;
    for (const child of children) {
      if (child.type === 'mdxJsxFlowElement' || child.type === 'mdxJsxTextElement') {
        const cls = getAttrString(child, 'className') ?? getAttrString(child, 'class') ?? '';
        if (cls.split(/\s+/).includes('eb-caption') || child.name === 'figcaption') {
          const txt = extractPlainText(child.children);
          if (txt) return txt;
        }
      }
      if (Array.isArray(child.children)) {
        const found = walk(child.children);
        if (found) return found;
      }
    }
    return undefined;
  };
  return walk(node.children);
}

const mdxProcessor = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkMath)
  .use(remarkMdx);

/**
 * Parse MDX content via remark-mdx AST and extract math environments,
 * exercise items, cross-references, and index marks.
 * Automatically ignores fenced code blocks and comments.
 */
export function scanMdxPageAst(source: string): PageAstScanResult {
  const envs: ScannedMathEnv[] = [];
  const exercises: ScannedExerciseItem[] = [];
  const floats: ScannedFloat[] = [];
  const refs: ScannedRef[] = [];
  const indices: ScannedIndexMark[] = [];

  if (!source.trim()) {
    return { envs, exercises, floats, refs, indices };
  }

  const tree = mdxProcessor.parse(source);
  const perKindCount = new Map<MathEnvKind, number>();
  const perFloatCount = new Map<'table' | 'figure', number>();
  let currentProblemSetSection: string | undefined;
  let exerciseCounter = 0;

  visit(tree, (rawNode: any) => {
    if (rawNode.type !== 'mdxJsxFlowElement' && rawNode.type !== 'mdxJsxTextElement') {
      return;
    }
    const node = rawNode as MdxJsxNode;
    const tag = node.name;
    if (!tag) return;
    const line = node.position?.start?.line;

    if (tag in TAG_TO_MATH_KIND) {
      const kind = TAG_TO_MATH_KIND[tag];
      const indexInPage = perKindCount.get(kind) ?? 0;
      perKindCount.set(kind, indexInPage + 1);

      const titleProp = getAttrString(node, 'title') ?? extractTitleFromSlot(node);
      const autoNumber = getAttrBoolean(node, 'autoNumber');
      const numbered = getAttrBoolean(node, 'numbered');

      envs.push({
        kind,
        id: getAttrString(node, 'id'),
        rawLabel: getAttrString(node, 'rawLabel'),
        number: getAttrString(node, 'number'),
        autoNumber,
        numbered,
        title: titleProp,
        indexInPage,
        line,
      });
      return;
    }

    if (tag === 'ProblemSet') {
      currentProblemSetSection = getAttrString(node, 'section');
      exerciseCounter = 0;
      return;
    }

    if (tag === 'ExerciseItem') {
      exerciseCounter += 1;
      exercises.push({
        id: getAttrString(node, 'id'),
        rawLabel: getAttrString(node, 'rawLabel'),
        number: getAttrString(node, 'number') ?? String(exerciseCounter),
        section: getAttrString(node, 'section') ?? currentProblemSetSection,
        indexInSet: exerciseCounter,
        line,
      });
      return;
    }

    if (tag === 'Ref') {
      const target = getAttrString(node, 'target') ?? getAttrString(node, 'id');
      if (target) {
        refs.push({
          target,
          variant: getAttrString(node, 'variant'),
          line,
        });
      }
      return;
    }

    if (tag === 'div') {
      const cls = getAttrString(node, 'className') ?? getAttrString(node, 'class') ?? '';
      if (cls.split(/\s+/).includes('eb-table-wrap')) {
        const id = getAttrString(node, 'id');
        const rawLabel = getAttrString(node, 'data-raw-label') ?? getAttrString(node, 'rawLabel');
        const caption = getAttrString(node, 'data-caption') ?? extractCaptionParagraphText(node);
        if (id || rawLabel || caption) {
          const indexInPage = perFloatCount.get('table') ?? 0;
          perFloatCount.set('table', indexInPage + 1);
          floats.push({ kind: 'table', id, rawLabel, caption, indexInPage, line });
        }
      }
      return;
    }

    if (tag === 'WrapFigure' || tag === 'ChapterFigure' || tag === 'figure') {
      const id = getAttrString(node, 'id');
      const rawLabel = getAttrString(node, 'rawLabel') ?? getAttrString(node, 'data-raw-label');
      const caption =
        getAttrString(node, 'caption') ??
        getAttrString(node, 'data-caption') ??
        extractSlotText(node, 'caption') ??
        extractCaptionParagraphText(node);
      if (id || rawLabel || caption) {
        const indexInPage = perFloatCount.get('figure') ?? 0;
        perFloatCount.set('figure', indexInPage + 1);
        floats.push({ kind: 'figure', id, rawLabel, caption, indexInPage, line });
      }
      return;
    }

    if (tag === 'IndexMark') {
      const term = getAttrString(node, 'term');
      if (term) {
        const groupRaw = getAttrString(node, 'group');
        indices.push({
          term,
          subterm: getAttrString(node, 'subterm'),
          display: getAttrString(node, 'display'),
          sortKey: getAttrString(node, 'sortKey'),
          group: groupRaw === 'symbol' ? 'symbol' : 'main',
          see: getAttrString(node, 'see'),
          id: getAttrString(node, 'id'),
          line,
        });
      }
    }
  });

  return { envs, exercises, floats, refs, indices };
}
