export type MathEnvKind =
  | 'definition'
  | 'theorem'
  | 'lemma'
  | 'proposition'
  | 'corollary'
  | 'axiom'
  | 'postulate'
  | 'notation'
  | 'example'
  | 'proof'
  | 'remark'
  | 'hint'
  | 'special'
  | 'stepbox'
  | 'equation';

export type BookPageRole =
  | 'cover'
  | 'frontmatter'
  | 'part'
  | 'chapter'
  | 'section'
  | 'exercises'
  | 'backmatter';

export type XRefKind =
  | MathEnvKind
  | 'chapter'
  | 'section'
  | 'exercise-item'
  | 'figure'
  | 'table';

export interface CounterPolicy {
  resetOn: 'chapter' | 'section' | 'none';
  /**
   * Counter groups: environments in the same group share one counter sequence.
   * Example (default MDX): { theoremLike: ['definition','theorem','lemma','proposition','corollary','axiom','postulate','notation','example'], equation: ['equation'] }
   * Example: { shared: ['definition','theorem','lemma','proposition','corollary','axiom','postulate','notation','example','equation'] }
   */
  groups: Record<string, MathEnvKind[]>;
  /** Environments that never receive an automatic number (e.g. proof, remark, hint, special). */
  unnumbered: MathEnvKind[];
  /** Numbering string template. */
  format: 'chapter.seq' | 'section.seq' | 'seq';
}

export type BookThemeId = string;
export type BookPunctuationStyle = 'cn-circle' | 'cn-dot';

export interface BookPublicationMeta {
  /** Short editorial edition label shown on cover, e.g. "第四版 · 开放获取中文电子版" */
  editionLabel?: string;
  /** Original release date string, e.g. "2024年8月4日" */
  releaseDate?: string;
  /** License short name, e.g. "CC BY-NC 4.0" */
  license?: string;
  /** License description text */
  licenseText?: string;
  /** License URL */
  licenseUrl?: string;
  /** Optional LaTeX equation displayed on cover (e.g. Fibonacci formula) */
  coverEquation?: string;
  /** Explanation text for the cover equation */
  coverEquationNote?: string;
  /** Link target for the cover equation explanation */
  coverEquationHref?: string;
  /** Original author website */
  authorSite?: { label: string; href: string; note?: string };
  /** Original author email */
  authorEmail?: string;
  /** Translator websites */
  translatorSites?: Array<{ label: string; href: string }>;
  /** Translator feedback email */
  translatorEmail?: string;
}

export interface BookConfig {
  id: string;
  title: string;
  subtitle?: string;
  authors: string[];
  translators?: string[];
  description?: string;
  language?: string;
  sourceMode: 'mdx' | 'latex-imported';
  /** Visual presentation preset. Defaults to `'elegant-default'`. */
  theme?: BookThemeId;
  /** Chinese full stop style: `'cn-circle'` (`。`) or `'cn-dot'` (`．`, GB/T 15834 scientific fullwidth stop). */
  punctuationStyle?: BookPunctuationStyle;
  counterPolicy: CounterPolicy;
  /** Optional explicit ordered list of pageIds (relative to book root, without extension). */
  tocOrder?: string[];
  /** Optional links or metadata shown on cover. */
  links?: Array<{ label: string; href: string }>;
  /** Optional publication colophon & cover presentation metadata. */
  publication?: BookPublicationMeta;
}

export interface BookPageFrontmatter {
  title: string;
  description?: string;
  book?: string;
  role?: BookPageRole;
  part?: number;
  chapter?: number;
  section?: string;
  order?: number;
  label?: string;
  rawLabels?: string[];
  tocDepth?: number;
  print?: boolean;
  sourceFile?: string;
}

export interface BookPageInput {
  /** Page id relative to book directory, e.g. "ch-01/1a" or "preface". */
  pageId: string;
  frontmatter: BookPageFrontmatter;
  /** Optional raw MDX/Markdown body (without frontmatter, or full raw file). */
  body?: string;
}

export interface BookPageNode {
  pageId: string;
  bookId: string;
  route: string;
  role: BookPageRole;
  title: string;
  description?: string;
  part?: number;
  chapter?: number;
  section?: string;
  order: number;
  label?: string;
  rawLabels: string[];
  tocDepth: number;
  print: boolean;
  sourceFile?: string;
  prevPageId?: string;
  nextPageId?: string;
}

export interface BookTocChapterGroup {
  chapter?: number;
  chapterPage?: BookPageNode;
  pages: BookPageNode[];
}

export interface BookTocPartGroup {
  part?: number;
  partPage?: BookPageNode;
  chapters: BookTocChapterGroup[];
}

export interface BookManifest {
  bookId: string;
  config: BookConfig;
  pages: BookPageNode[];
  byPageId: Record<string, BookPageNode>;
  frontmatterPages: BookPageNode[];
  parts: BookTocPartGroup[];
  backmatterPages: BookPageNode[];
}

export interface SourceLocation {
  file: string;
  line: number;
}

export interface XRefTarget {
  /** Normalized canonical target id (e.g. "thm:complex-number", "addfn", "eq:1-2"). */
  targetId: string;
  /** All accepted lookup keys (raw labels with spaces, canonical id, anchor). */
  rawLabels: string[];
  kind: XRefKind;
  pageId: string;
  route: string;
  /** DOM element id (without leading '#'). */
  anchor: string;
  /** Computed or manually overridden display number, e.g. "1.3", "1A", "13". */
  number?: string;
  /** Human-readable label prefix (e.g. "定理", "定义", "例"). */
  kindLabel: string;
  /** Optional title extracted from prop or slot="title". */
  title?: string;
  /** Positional index in page (0-based) for unlabeled environments. */
  indexInPage?: number;
  sourceLoc?: SourceLocation;
}

export interface ResolvedRef {
  rawTarget: string;
  normalizedTarget: string;
  resolved?: XRefTarget;
  pageId: string;
  line?: number;
}

export interface XRefIndex {
  /** Lookup by canonical id, raw label, or anchor. */
  byKey: Record<string, XRefTarget>;
  /** Lookup by pageId -> ordered list of targets defined on that page. */
  byPage: Record<string, XRefTarget[]>;
  /** Positional lookup: `${pageId}:${kind}:${indexInPage}` -> target. */
  byPosition: Record<string, XRefTarget>;
  /** All targets in global reading order. */
  all: XRefTarget[];
  /** All resolved/unresolved <Ref> occurrences across the book. */
  refs: ResolvedRef[];
}

export interface IndexOccurrence {
  pageId: string;
  route: string;
  anchor: string;
  sectionLabel: string;
  pageTitle: string;
}

export interface IndexEntry {
  term: string;
  subterm?: string;
  display: string;
  sortKey: string;
  group: 'main' | 'symbol';
  see?: string;
  occurrences: IndexOccurrence[];
}

export interface BookIndices {
  main: IndexEntry[];
  symbol: IndexEntry[];
}

export type DiagnosticSeverity = 'info' | 'warning' | 'error';

export interface DiagnosticItem {
  code: string;
  severity: DiagnosticSeverity;
  message: string;
  pageId?: string;
  sourceLoc?: SourceLocation;
  excerpt?: string;
  excerptSha256?: string;
}

export interface BookSemanticBundle {
  bookId: string;
  config: BookConfig;
  manifest: BookManifest;
  xref: XRefIndex;
  indices: BookIndices;
  diagnostics: DiagnosticItem[];
}
