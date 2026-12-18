import { z } from 'zod';
import type { CounterPolicy, MathEnvKind, XRefKind } from './types.js';

export const MATH_ENV_KINDS = [
  'definition',
  'theorem',
  'lemma',
  'proposition',
  'corollary',
  'axiom',
  'postulate',
  'notation',
  'example',
  'proof',
  'remark',
  'hint',
  'special',
  'stepbox',
  'equation',
] as const;

export const MathEnvKindSchema = z.enum(MATH_ENV_KINDS);

export const BookPageRoleSchema = z.enum([
  'cover',
  'frontmatter',
  'part',
  'chapter',
  'section',
  'exercises',
  'backmatter',
]);

export const CounterPolicySchema = z.object({
  resetOn: z.enum(['chapter', 'section', 'none']).default('chapter'),
  groups: z.record(z.string(), z.array(MathEnvKindSchema)),
  unnumbered: z.array(MathEnvKindSchema).default(['proof', 'remark', 'hint', 'special', 'stepbox']),
  format: z.enum(['chapter.seq', 'section.seq', 'seq']).default('chapter.seq'),
});

export const DEFAULT_MDX_COUNTER_POLICY: CounterPolicy = {
  resetOn: 'chapter',
  groups: {
    theoremLike: [
      'definition',
      'theorem',
      'lemma',
      'proposition',
      'corollary',
      'axiom',
      'postulate',
      'notation',
      'example',
    ],
    equation: ['equation'],
  },
  unnumbered: ['proof', 'remark', 'hint', 'special', 'stepbox'],
  format: 'chapter.seq',
};

export const SHARED_COUNTER_POLICY: CounterPolicy = {
  resetOn: 'chapter',
  groups: {
    shared: [
      'definition',
      'theorem',
      'lemma',
      'proposition',
      'corollary',
      'axiom',
      'postulate',
      'notation',
      'example',
      'equation',
    ],
  },
  unnumbered: ['proof', 'remark', 'hint', 'special', 'stepbox'],
  format: 'chapter.seq',
};

export const BookThemeIdSchema = z.string().regex(/^[a-z][a-z0-9-]*$/);
export const BookPunctuationStyleSchema = z.enum(['cn-circle', 'cn-dot']);

export const BookPublicationMetaSchema = z.object({
  editionLabel: z.string().optional(),
  releaseDate: z.string().optional(),
  license: z.string().optional(),
  licenseText: z.string().optional(),
  licenseUrl: z.string().optional(),
  coverEquation: z.string().optional(),
  coverEquationNote: z.string().optional(),
  coverEquationHref: z.string().optional(),
  authorSite: z
    .object({
      label: z.string(),
      href: z.string(),
      note: z.string().optional(),
    })
    .optional(),
  authorEmail: z.string().optional(),
  translatorSites: z.array(z.object({ label: z.string(), href: z.string() })).optional(),
  translatorEmail: z.string().optional(),
});

export const BookConfigSchema = z.object({
  id: z.string().trim().min(1),
  title: z.string().trim().min(1),
  subtitle: z.string().optional(),
  authors: z.array(z.string()).default([]),
  translators: z.array(z.string()).optional(),
  description: z.string().optional(),
  language: z.string().default('zh-CN'),
  sourceMode: z.enum(['mdx', 'latex-imported']).default('mdx'),
  theme: BookThemeIdSchema.default('elegant-default'),
  punctuationStyle: BookPunctuationStyleSchema.default('cn-circle'),
  counterPolicy: CounterPolicySchema.default(DEFAULT_MDX_COUNTER_POLICY),
  tocOrder: z.array(z.string()).optional(),
  links: z.array(z.object({ label: z.string(), href: z.string() })).optional(),
  publication: BookPublicationMetaSchema.optional(),
});

export const BookPageFrontmatterSchema = z.object({
  title: z.string().trim().min(1),
  description: z.string().optional(),
  book: z.string().trim().min(1).optional(),
  role: BookPageRoleSchema.optional(),
  part: z.number().int().positive().optional(),
  chapter: z.number().int().nonnegative().optional(),
  section: z.string().trim().min(1).optional(),
  order: z.number().int().optional(),
  label: z.string().trim().min(1).optional(),
  rawLabels: z.array(z.string()).optional(),
  tocDepth: z.number().int().min(1).max(6).optional(),
  print: z.boolean().optional(),
  sourceFile: z.string().optional(),
});

export const KIND_DISPLAY_LABELS: Record<XRefKind, string> = {
  definition: '定义',
  theorem: '定理',
  lemma: '引理',
  proposition: '命题',
  corollary: '推论',
  axiom: '公理',
  postulate: '公设',
  notation: '记号',
  example: '例',
  proof: '证明',
  remark: '注',
  hint: '提示',
  special: '假设',
  stepbox: '步骤',
  equation: '式',
  chapter: '章',
  section: '节',
  'exercise-item': '习题',
  figure: '图',
  table: '表',
};

/**
 * Normalize a raw label (possibly containing spaces like "thm:complex number")
 * into a canonical lookup key while preserving prefixes like "thm:".
 */
export function normalizeLabelId(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}:._-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Turn any canonical label or fragment into a safe HTML DOM id (no colons/spaces).
 */
export function toDomAnchor(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[:\s/]+/g, '-')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || 'ref';
}

export function isMathEnvKind(val: string): val is MathEnvKind {
  return (MATH_ENV_KINDS as readonly string[]).includes(val);
}
