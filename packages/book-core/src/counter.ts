import {
  KIND_DISPLAY_LABELS,
  normalizeLabelId,
  toDomAnchor,
} from './schema.js';
import { scanMdxPageAst } from './mdxScanner.js';
import type {
  BookConfig,
  BookIndices,
  BookManifest,
  BookSemanticBundle,
  DiagnosticItem,
  IndexEntry,
  MathEnvKind,
  ResolvedRef,
  XRefIndex,
  XRefTarget,
} from './types.js';

export interface BuildSemanticOptions {
  /** 'warn' emits diagnostics; 'strict' throws on duplicate keys or unresolved refs. */
  mode?: 'warn' | 'strict';
}

function findCounterGroup(config: BookConfig, kind: MathEnvKind): string | null {
  if (config.counterPolicy.unnumbered.includes(kind)) return null;
  for (const [groupName, kinds] of Object.entries(config.counterPolicy.groups)) {
    if (kinds.includes(kind)) return groupName;
  }
  return null;
}

function formatNumber(
  config: BookConfig,
  seq: number,
  chapter?: number,
  section?: string,
): string {
  switch (config.counterPolicy.format) {
    case 'section.seq':
      return section ? `${section}.${seq}` : chapter !== undefined ? `${chapter}.${seq}` : String(seq);
    case 'seq':
      return String(seq);
    case 'chapter.seq':
    default:
      return chapter !== undefined ? `${chapter}.${seq}` : String(seq);
  }
}

/**
 * Single semantic source of truth for a book:
 * - Walks manifest pages in strict reading order
 * - Scans each page with remark-mdx AST
 * - Allocates chapter/section-scoped shared counters
 * - Builds cross-page XRefIndex, BookIndices, and Diagnostics
 */
export function buildBookSemanticBundle(
  manifest: BookManifest,
  pageBodies: Record<string, string>,
  options: BuildSemanticOptions = {},
): BookSemanticBundle {
  const mode = options.mode ?? 'warn';
  const config = manifest.config;
  const diagnostics: DiagnosticItem[] = [];

  const byKey: Record<string, XRefTarget> = {};
  const byPage: Record<string, XRefTarget[]> = {};
  const byPosition: Record<string, XRefTarget> = {};
  const allTargets: XRefTarget[] = [];
  const usedAnchors = new Set<string>();
  const pendingRefs: Array<{ pageId: string; target: string; line?: number }> = [];

  const mainIndexMap = new Map<string, IndexEntry>();
  const symbolIndexMap = new Map<string, IndexEntry>();

  const registerTarget = (target: XRefTarget) => {
    // Ensure unique DOM anchor
    let anchor = target.anchor;
    if (usedAnchors.has(anchor)) {
      let suffix = 2;
      while (usedAnchors.has(`${anchor}-${suffix}`)) suffix++;
      diagnostics.push({
        code: 'DUPLICATE_ANCHOR',
        severity: 'warning',
        message: `Duplicate anchor "${anchor}" on page "${target.pageId}", disambiguated to "${anchor}-${suffix}".`,
        pageId: target.pageId,
        sourceLoc: target.sourceLoc,
      });
      anchor = `${anchor}-${suffix}`;
      target.anchor = anchor;
    }
    usedAnchors.add(anchor);

    allTargets.push(target);
    if (!byPage[target.pageId]) byPage[target.pageId] = [];
    byPage[target.pageId].push(target);

    if (target.indexInPage !== undefined) {
      byPosition[`${target.pageId}:${target.kind}:${target.indexInPage}`] = target;
    }

    const keys = new Set<string>([target.targetId, target.anchor, ...target.rawLabels]);
    for (const rawKey of [...keys]) {
      const norm = normalizeLabelId(rawKey);
      if (norm) keys.add(norm);
    }

    for (const key of keys) {
      if (!key) continue;
      if (byKey[key] && byKey[key] !== target) {
        diagnostics.push({
          code: 'DUPLICATE_LABEL',
          severity: 'warning',
          message: `Duplicate reference key "${key}" on page "${target.pageId}" (previously defined on "${byKey[key].pageId}").`,
          pageId: target.pageId,
          sourceLoc: target.sourceLoc,
        });
      }
      byKey[key] = target;
    }
  };

  // Counter state across pages
  let currentScopeKey = '';
  const groupCounters = new Map<string, number>();
  const floatCounters = new Map<'table' | 'figure', number>();
  let globalIndexMarkSeq = 0;

  for (const page of manifest.pages) {
    // Determine counter reset scope
    const scopeKey =
      config.counterPolicy.resetOn === 'chapter'
        ? `ch:${page.chapter ?? 'none'}`
        : config.counterPolicy.resetOn === 'section'
          ? `sec:${page.chapter ?? 'none'}:${page.section ?? 'none'}`
          : 'book';

    if (scopeKey !== currentScopeKey) {
      currentScopeKey = scopeKey;
      groupCounters.clear();
      floatCounters.clear();
    }

    // 1. Register page-level chapter/section labels (e.g. cp1 -> "1", 1Aref -> "1A")
    if (page.rawLabels.length > 0) {
      const pageKind = page.role === 'chapter' ? 'chapter' : 'section';
      const pageNumber =
        pageKind === 'chapter'
          ? page.chapter !== undefined
            ? String(page.chapter)
            : undefined
          : page.section ?? (page.chapter !== undefined ? String(page.chapter) : undefined);

      const primary = normalizeLabelId(page.rawLabels[0]);
      registerTarget({
        targetId: primary,
        rawLabels: page.rawLabels,
        kind: pageKind,
        pageId: page.pageId,
        route: page.route,
        anchor: toDomAnchor(primary),
        number: pageNumber,
        kindLabel: KIND_DISPLAY_LABELS[pageKind],
        title: page.title,
      });
    }

    // 2. Scan page MDX AST
    const body = pageBodies[page.pageId] ?? '';
    const scan = scanMdxPageAst(body);

    // 3. Process math environments & equations
    for (const env of scan.envs) {
      const groupName = findCounterGroup(config, env.kind);

      // Equation only counts when numbered !== false (default true if id or numbered is set; false if numbered={false})
      const shouldAutoNumber =
        env.kind === 'equation'
          ? env.numbered !== false && env.autoNumber !== false && groupName !== null
          : env.autoNumber !== false && groupName !== null;

      let displayNumber: string | undefined;
      if (env.number !== undefined && env.number.trim() !== '') {
        displayNumber = env.number.trim();
        // If manual number is set AND it's a numbered group without autoNumber=false, do NOT break auto sequence unless needed;
        // Keep manual numbering independent of the automatic counter.
      } else if (shouldAutoNumber && groupName) {
        const nextSeq = (groupCounters.get(groupName) ?? 0) + 1;
        groupCounters.set(groupName, nextSeq);
        displayNumber = formatNumber(config, nextSeq, page.chapter, page.section);
      }

      const rawLabels: string[] = [];
      if (env.id) rawLabels.push(env.id);
      if (env.rawLabel && !rawLabels.includes(env.rawLabel)) rawLabels.push(env.rawLabel);

      const canonicalId =
        rawLabels.length > 0
          ? normalizeLabelId(rawLabels[0])
          : `${page.pageId}:${env.kind}:${env.indexInPage}`;

      const anchor =
        rawLabels.length > 0
          ? toDomAnchor(rawLabels[0])
          : toDomAnchor(`env-${env.kind}-${displayNumber ?? `${page.pageId}-${env.indexInPage}`}`);

      registerTarget({
        targetId: canonicalId,
        rawLabels,
        kind: env.kind,
        pageId: page.pageId,
        route: page.route,
        anchor,
        number: displayNumber,
        kindLabel: KIND_DISPLAY_LABELS[env.kind],
        title: env.title,
        indexInPage: env.indexInPage,
        sourceLoc: env.line ? { file: page.sourceFile ?? page.pageId, line: env.line } : undefined,
      });
    }

    // 4. Process ExerciseItems (for cross-references like \ref{item:ex_1c_13})
    for (const ex of scan.exercises) {
      const rawLabels: string[] = [];
      if (ex.id) rawLabels.push(ex.id);
      if (ex.rawLabel && !rawLabels.includes(ex.rawLabel)) rawLabels.push(ex.rawLabel);

      const canonicalId =
        rawLabels.length > 0
          ? normalizeLabelId(rawLabels[0])
          : `${page.pageId}:exercise:${ex.indexInSet}`;
      const anchor =
        rawLabels.length > 0
          ? toDomAnchor(rawLabels[0])
          : toDomAnchor(`ex-${ex.section ?? page.section ?? page.chapter ?? 'x'}-${ex.number ?? ex.indexInSet}`);

      registerTarget({
        targetId: canonicalId,
        rawLabels,
        kind: 'exercise-item',
        pageId: page.pageId,
        route: page.route,
        anchor,
        number: ex.number ?? String(ex.indexInSet),
        kindLabel: KIND_DISPLAY_LABELS['exercise-item'],
        sourceLoc: ex.line ? { file: page.sourceFile ?? page.pageId, line: ex.line } : undefined,
      });
    }

    // 4b. Process labeled/captioned floats (tables & figures) with independent counters
    for (const fl of scan.floats) {
      const nextSeq = (floatCounters.get(fl.kind) ?? 0) + 1;
      floatCounters.set(fl.kind, nextSeq);
      const displayNumber = formatNumber(config, nextSeq, page.chapter, page.section);

      const rawLabels: string[] = [];
      if (fl.rawLabel) rawLabels.push(fl.rawLabel);
      if (fl.id && !rawLabels.includes(fl.id)) rawLabels.push(fl.id);
      if (rawLabels.length === 0) continue;

      const canonicalId = normalizeLabelId(rawLabels[0]);
      const anchor = toDomAnchor(rawLabels[0]);

      registerTarget({
        targetId: canonicalId,
        rawLabels,
        kind: fl.kind,
        pageId: page.pageId,
        route: page.route,
        anchor,
        number: displayNumber,
        kindLabel: KIND_DISPLAY_LABELS[fl.kind],
        title: fl.caption,
        indexInPage: fl.indexInPage,
        sourceLoc: fl.line ? { file: page.sourceFile ?? page.pageId, line: fl.line } : undefined,
      });
    }

    // 5. Collect Refs for second pass
    for (const r of scan.refs) {
      pendingRefs.push({ pageId: page.pageId, target: r.target, line: r.line });
    }

    // 6. Collect IndexMarks
    const sectionLabel =
      page.role === 'exercises'
        ? page.section
          ? `习题 ${page.section}`
          : page.chapter !== undefined
            ? `习题 ${page.chapter}`
            : page.title
        : page.section ?? (page.chapter !== undefined ? `第 ${page.chapter} 章` : page.title);
    for (const idxMark of scan.indices) {
      globalIndexMarkSeq += 1;
      const anchor = idxMark.id ? toDomAnchor(idxMark.id) : `idx-${globalIndexMarkSeq}`;
      const map = idxMark.group === 'symbol' ? symbolIndexMap : mainIndexMap;
      const key = `${idxMark.term}::${idxMark.subterm ?? ''}`;
      let entry = map.get(key);
      if (!entry) {
        entry = {
          term: idxMark.term,
          subterm: idxMark.subterm,
          display: idxMark.display ?? idxMark.subterm ?? idxMark.term,
          sortKey: idxMark.sortKey ?? idxMark.term,
          group: idxMark.group,
          see: idxMark.see,
          occurrences: [],
        };
        map.set(key, entry);
      }
      if (!idxMark.see) {
        entry.occurrences.push({
          pageId: page.pageId,
          route: page.route,
          anchor,
          sectionLabel,
          pageTitle: page.title,
        });
      }
    }
  }

  // Second pass: resolve all cross-references across the entire book
  const resolvedRefs: ResolvedRef[] = [];
  for (const r of pendingRefs) {
    const normalized = normalizeLabelId(r.target);
    const found = byKey[r.target] ?? byKey[normalized] ?? byKey[toDomAnchor(r.target)];
    if (!found) {
      const page = manifest.byPageId[r.pageId];
      diagnostics.push({
        code: 'UNRESOLVED_REF',
        severity: 'warning',
        message: `Unresolved <Ref target="${r.target}" /> on page "${r.pageId}".`,
        pageId: r.pageId,
        sourceLoc: r.line ? { file: page?.sourceFile ?? r.pageId, line: r.line } : undefined,
      });
    }
    resolvedRefs.push({
      rawTarget: r.target,
      normalizedTarget: normalized,
      resolved: found,
      pageId: r.pageId,
      line: r.line,
    });
  }

  const mainCollator = new Intl.Collator('zh-CN-u-co-pinyin', { sensitivity: 'base', numeric: true });
  const symCollator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

  const indices: BookIndices = {
    main: Array.from(mainIndexMap.values()).sort((a, b) => mainCollator.compare(a.sortKey, b.sortKey)),
    symbol: Array.from(symbolIndexMap.values()).sort((a, b) => symCollator.compare(a.sortKey, b.sortKey)),
  };

  if (mode === 'strict' && diagnostics.some((d) => d.severity === 'warning' || d.severity === 'error')) {
    const first = diagnostics.find((d) => d.severity === 'warning' || d.severity === 'error')!;
    throw new Error(`[book-core strict] ${first.code}: ${first.message}`);
  }

  const xref: XRefIndex = {
    byKey,
    byPage,
    byPosition,
    all: allTargets,
    refs: resolvedRefs,
  };

  return {
    bookId: manifest.bookId,
    config,
    manifest,
    xref,
    indices,
    diagnostics,
  };
}
