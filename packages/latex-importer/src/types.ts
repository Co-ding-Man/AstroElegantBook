import type {
  BookConfig,
  BookPageFrontmatter,
  BookPageRole,
  BookSemanticBundle,
  DiagnosticItem,
  MathEnvKind,
  SourceLocation,
} from '@eb/book-core';

export interface MacroDefinition {
  name: string;
  numArgs: number;
  body: string;
  kind: 'newcommand' | 'mathoperator';
}

export interface CustomTheoremDef {
  envName: string;
  displayName: string;
  style: string;
  prefix: string;
}

export interface PagePlan {
  /** Logical pageId relative to book output dir, e.g. "frontmatter/preface-trans", "ch-01/index", "ch-01/1a" */
  pageId: string;
  /** Output file path relative to book output dir, e.g. "ch-01/1a.mdx" */
  outRelPath: string;
  /** Source .tex file path relative to LaTeX project root, e.g. "Chapter_1/1A.tex" */
  sourceFile: string;
  /** Absolute path to source .tex file */
  sourceAbsPath: string;
  /** Optional inline LaTeX slice when chapters are split from a single-file master .tex */
  inlineSource?: string;
  role: BookPageRole;
  chapter?: number;
  section?: string;
  order: number;
  title: string;
  description?: string;
  label?: string;
  rawLabels: string[];
}

export interface LatexProjectMeta {
  title: string;
  subtitle?: string;
  authors: string[];
  translators?: string[];
  links: Array<{ label: string; href: string }>;
}

export interface LatexProject {
  rootDir: string;
  masterFile: string;
  meta: LatexProjectMeta;
  macros: Map<string, MacroDefinition>;
  theoremDefs: Map<string, CustomTheoremDef>;
  pages: PagePlan[];
  /** Extra top-level \index{...} entries in master .tex (e.g. |see{...} cross-refs). */
  masterIndexRaw: string[];
}

export interface AssetRequest {
  /** Raw path from \includegraphics, e.g. "figure/MathematicaT/Axes" or "image/artworkT/Descartes2.jpg" */
  rawPath: string;
  /** Resolved public URL emitted in MDX, e.g. "/books/sample-guide/assets/axes.png" */
  publicUrl: string;
  /** Output path relative to assetsDir */
  outRelPath: string;
  sourceLoc?: SourceLocation;
}

export interface AssetConversionResult {
  requested: number;
  copied: number;
  convertedPdf: number;
  skippedUpToDate: number;
  missing: Array<{ rawPath: string; sourceLoc?: SourceLocation }>;
}

export interface OverrideRule {
  file: string;
  match: {
    excerptSha256?: string;
    exact?: string;
  };
  action: 'replace_latex' | 'replace_mdx';
  replacement: string;
  reason?: string;
}

export interface ProfileDefinition {
  id: string;
  defaultBookId: string;
  /** Whether top-level `enumerate` on `role: "exercises"` pages should be treated as a `ProblemSet`. */
  allowBareEnumerateExercises?: boolean;
  buildBookConfig: (project: LatexProject, bookId: string) => BookConfig;
  /** Layer 3 AST node handlers invoked before Layer 2 and Layer 1. */
  handleEnvironment?: (node: any, ctx: ConversionContext) => string | null;
  handleMacro?: (node: any, ctx: ConversionContext) => string | null;
  handleGroup?: (node: any, ctx: ConversionContext) => string | null;
  /** Post-process raw page AST nodes (e.g. extract \vfill epigraph blocks). */
  transformBlockSequence?: (nodes: any[], ctx: ConversionContext) => any[];
}

export interface SourceBlock {
  tag: string;
  line: number;
  id?: string;
  rawLabel?: string;
}

export interface ConversionContext {
  sourceBlocks: SourceBlock[];
  bookId: string;
  project: LatexProject;
  page: PagePlan;
  profile: ProfileDefinition;
  /** LF-normalized original LaTeX source string for exact position-based math slicing. */
  source: string;
  diagnostics: DiagnosticItem[];
  assets: Map<string, AssetRequest>;
  footnotes: Array<{ id: string; content: string }>;
  /** Tracked state during conversion */
  inMath: boolean;
  listDepth: number;
  suppressFirstHeading: boolean;
  verbatimBlocks?: Array<{ lang: string; code: string }>;
  verbatimInlines?: string[];
  /** Render helpers exposed to layers */
  renderNodes: (nodes: any[], opts?: { inline?: boolean; trim?: boolean }) => string;
  renderNode: (node: any, opts?: { inline?: boolean }) => string;
  renderMathNodes: (nodes: any[]) => string;
  renderMathString: (latex: string) => string;
  registerAsset: (rawPath: string, line?: number) => string;
  addDiagnostic: (
    code: string,
    severity: 'info' | 'warning' | 'error',
    message: string,
    opts?: { line?: number; excerpt?: string },
  ) => void;
  addFootnote: (content: string) => string;
  reserveFootnoteMark: () => string;
  resolveFootnoteText: (content: string) => string;
}

export interface ConvertedPage {
  plan: PagePlan;
  frontmatter: BookPageFrontmatter;
  body: string;
  fullMdx: string;
  sourceBlocks: SourceBlock[];
  diagnostics: DiagnosticItem[];
}

export interface ImportOptions {
  profile: 'generic' | ProfileDefinition;
  srcDir: string;
  outDir: string;
  assetsDir?: string;
  bookId?: string;
  masterFile?: string;
  chapters?: number[];
  overridesFile?: string;
  copyAssets?: boolean;
  validateWithBookCore?: boolean;
}

export interface ImportReport {
  bookId: string;
  profile: string;
  srcDir: string;
  outDir: string;
  assetsDir?: string;
  pagesEmitted: number;
  assets: AssetConversionResult;
  importerDiagnostics: DiagnosticItem[];
  bookCoreDiagnostics: DiagnosticItem[];
  bundle?: BookSemanticBundle;
}

export type ElegantEnvMapping = {
  kind: MathEnvKind;
  tag: string;
  defaultPrefix?: string;
  defaultLabel?: string;
  unnumbered?: boolean;
};
