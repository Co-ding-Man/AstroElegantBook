import { printRaw } from '@unified-latex/unified-latex-util-print-raw';
import { normalizeLabelId } from '@eb/book-core';
import type { ConversionContext, ElegantEnvMapping } from '../types.js';
import { getArgNodes, getLastMandatoryArgNodes, renderListEnv } from './genericLatex.js';
import {
  formatJsxAttrs,
  hasRichTitleContent,
  nodesToPlainText,
  parseIndexSpec,
} from './utils.js';

const ELEGANT_ENV_MAP: Record<string, ElegantEnvMapping> = {
  definition: { kind: 'definition', tag: 'Definition', defaultPrefix: 'def' },
  'definition*': { kind: 'definition', tag: 'Definition', unnumbered: true },
  theorem: { kind: 'theorem', tag: 'Theorem', defaultPrefix: 'thm' },
  'theorem*': { kind: 'theorem', tag: 'Theorem', unnumbered: true },
  lemma: { kind: 'lemma', tag: 'Lemma', defaultPrefix: 'lem' },
  'lemma*': { kind: 'lemma', tag: 'Lemma', unnumbered: true },
  proposition: { kind: 'proposition', tag: 'Proposition', defaultPrefix: 'pro' },
  'proposition*': { kind: 'proposition', tag: 'Proposition', unnumbered: true },
  corollary: { kind: 'corollary', tag: 'Corollary', defaultPrefix: 'cor' },
  'corollary*': { kind: 'corollary', tag: 'Corollary', unnumbered: true },
  axiom: { kind: 'axiom', tag: 'Axiom', defaultPrefix: 'axi' },
  'axiom*': { kind: 'axiom', tag: 'Axiom', unnumbered: true },
  postulate: { kind: 'postulate', tag: 'Postulate', defaultPrefix: 'pos' },
  'postulate*': { kind: 'postulate', tag: 'Postulate', unnumbered: true },
  notation: { kind: 'notation', tag: 'Notation', defaultPrefix: 'nta' },
  'notation*': { kind: 'notation', tag: 'Notation', unnumbered: true },
  example: { kind: 'example', tag: 'Example', defaultPrefix: 'exa' },
  'example*': { kind: 'example', tag: 'Example', unnumbered: true },
  examp: { kind: 'example', tag: 'Example', defaultPrefix: 'exa' },
  'examp*': { kind: 'example', tag: 'Example', unnumbered: true },
  exercise: { kind: 'example', tag: 'Example', defaultPrefix: 'exer', defaultLabel: '练习' },
  'exercise*': { kind: 'example', tag: 'Example', defaultLabel: '练习', unnumbered: true },
  problem: { kind: 'example', tag: 'Example', defaultPrefix: 'prob', defaultLabel: '例题' },
  'problem*': { kind: 'example', tag: 'Example', defaultLabel: '例题', unnumbered: true },
  property: { kind: 'proposition', tag: 'Proposition', defaultPrefix: 'prop', defaultLabel: '性质' },
  'property*': { kind: 'proposition', tag: 'Proposition', defaultLabel: '性质', unnumbered: true },
  special1: { kind: 'special', tag: 'SpecialAssumption', defaultPrefix: 'special1ref', unnumbered: true },
  'special1*': { kind: 'special', tag: 'SpecialAssumption', unnumbered: true },
  remark: { kind: 'remark', tag: 'Remark', unnumbered: true },
  conclusion: { kind: 'remark', tag: 'Remark', defaultLabel: '结论', unnumbered: true },
  assumption: { kind: 'remark', tag: 'Remark', defaultLabel: '假设', unnumbered: true },
  hint: { kind: 'hint', tag: 'Hint', unnumbered: true },
  note: { kind: 'hint', tag: 'Hint', defaultLabel: '注意', unnumbered: true },
  stepbox: { kind: 'stepbox', tag: 'StepBox', unnumbered: true },
};

const FONT_SWITCHES = new Set([
  'bf',
  'bfseries',
  'it',
  'itshape',
  'citshape',
  'small',
  'hfill',
  'color',
  'rm',
  'sf',
  'tt',
  'em',
]);

/**
 * Determine if a `{...}` group node is a valid bare ElegantBook label argument (not a body group like `{\bf ...}`).
 */
function isPlainLabelGroup(groupNode: any): boolean {
  if (!groupNode || groupNode.type !== 'group' || !Array.isArray(groupNode.content)) {
    return false;
  }
  const meaningful = groupNode.content.filter((c: any) => c.type !== 'comment');
  if (meaningful.length === 0) return true; // empty {} label arg
  // Must not start with a font switch or contain macros/math
  for (const c of meaningful) {
    if (c.type === 'macro' || c.type === 'inlinemath' || c.type === 'displaymath' || c.type === 'environment') {
      return false;
    }
  }
  const text = nodesToPlainText(meaningful);
  // Labels in LaTeX are ASCII/alphanumeric/spaces/colons/underscores/hyphens/dots/stars
  return /^[\p{L}\p{N}\s:._*+-]*$/u.test(text) && text.length <= 80;
}

/**
 * Determine if a `{...}` group node is a valid bare ElegantBook `{title}` argument (not a body font group `{\bf ...}`).
 */
function isTitleGroup(groupNode: any): boolean {
  if (!groupNode || groupNode.type !== 'group' || !Array.isArray(groupNode.content)) {
    return false;
  }
  const first = groupNode.content.find((c: any) => c.type !== 'whitespace' && c.type !== 'comment');
  if (!first) return true;
  if (first.type === 'macro' && FONT_SWITCHES.has(first.content)) {
    return false;
  }
  return true;
}

/**
 * Exact xparse `{ g o t\label g }` argument extractor for ElegantBook theorem-like environments.
 * Supports:
 * - `\begin{theorem}{title}{label}` -> auto-prefixes label (`thm:label`)
 * - `\begin{theorem}[title]{label}` -> auto-prefixes label (`thm:label`)
 * - `\begin{definition}[title]\label{addfn}` -> preserves exact raw label (`addfn`, no prefix)
 * - `\begin{definition}[title]` -> no label
 * - `\begin{theorem*}[title]` -> unnumbered
 */
export function extractElegantBoxHeader(
  node: any,
  prefix: string | undefined,
  isStarred: boolean,
): {
  titleNodes: any[];
  rawLabel?: string;
  bodyNodes: any[];
} {
  const content: any[] = [...(node.content ?? [])];
  let cursor = 0;

  const skipWsAndComments = () => {
    while (
      cursor < content.length &&
      (content[cursor].type === 'whitespace' || content[cursor].type === 'comment')
    ) {
      cursor += 1;
    }
  };

  let titleNodes: any[] = [];
  let rawLabel: string | undefined;

  // Check if unified-latex already parsed `[title]` into `node.args[0]`
  const optArg = node.args?.find((a: any) => a.openMark === '[' && Array.isArray(a.content));
  if (optArg) {
    titleNodes = optArg.content;
  } else {
    // Check for leading `{title}` group (xparse `g`)
    skipWsAndComments();
    const first = content[cursor];
    if (first && first.type === 'group' && isTitleGroup(first)) {
      // Peek next non-ws token to confirm `{title}{label}` or `{title}\label{...}`
      // (Avoid consuming a standalone body `{...}` if there's a parbreak right after and no label)
      const saveCursor = cursor;
      cursor += 1;
      skipWsAndComments();
      const second = content[cursor];
      if (
        (second && second.type === 'macro' && second.content === 'label') ||
        (second && second.type === 'group' && isPlainLabelGroup(second))
      ) {
        titleNodes = first.content ?? [];
      } else {
        // Only consume single `{title}` if it was on the same line as `\begin{env}`
        const envLine = node.position?.start?.line;
        const firstLine = first.position?.start?.line;
        if (envLine !== undefined && firstLine === envLine) {
          titleNodes = first.content ?? [];
        } else {
          cursor = saveCursor;
        }
      }
    }
  }

  // Now check for `t\label g` (explicit `\label{...}` OR bare `{label}`)
  if (!isStarred) {
    skipWsAndComments();
    const next = content[cursor];
    if (next && next.type === 'macro' && next.content === 'label') {
      const lbl = nodesToPlainText(getLastMandatoryArgNodes(next));
      if (lbl) rawLabel = lbl;
      cursor += 1;
    } else if (next && next.type === 'group' && isPlainLabelGroup(next)) {
      const envLine = node.position?.start?.line;
      const nextLine = next.position?.start?.line;
      // Only treat bare `{label}` as a label if on same line or immediately following title
      if (envLine === undefined || nextLine === undefined || nextLine - envLine <= 1) {
        const bare = nodesToPlainText(next.content ?? []);
        if (bare) {
          rawLabel = prefix && !bare.includes(':') ? `${prefix}:${bare}` : bare;
        }
        cursor += 1;
      }
    }
  }

  // Skip leading whitespace/parbreak right after header arguments
  while (
    cursor < content.length &&
    (content[cursor].type === 'whitespace' ||
      content[cursor].type === 'comment' ||
      content[cursor].type === 'parbreak')
  ) {
    cursor += 1;
  }

  return {
    titleNodes,
    rawLabel,
    bodyNodes: content.slice(cursor),
  };
}

/**
 * Extract all `\index` macros out of title AST nodes so titles stay clean for tooltips/headers
 * while every `<IndexMark />` is still emitted inside the component!
 */
function separateIndexMacrosFromTitle(nodes: any[]): { cleanNodes: any[]; indexMacros: any[] } {
  const cleanNodes: any[] = [];
  const indexMacros: any[] = [];

  for (const n of nodes) {
    if (n.type === 'macro' && n.content === 'index') {
      indexMacros.push(n);
      continue;
    }
    if (n.type === 'group' && Array.isArray(n.content)) {
      const sub = separateIndexMacrosFromTitle(n.content);
      indexMacros.push(...sub.indexMacros);
      cleanNodes.push({ ...n, content: sub.cleanNodes });
      continue;
    }
    cleanNodes.push(n);
  }
  return { cleanNodes, indexMacros };
}

/**
 * Render an `\index[group]{spec}` macro into `<IndexMark ... />`.
 */
export function renderIndexMacro(node: any, ctx: ConversionContext): string {
  const optArg = node.args?.find((a: any) => a.openMark === '[');
  const groupOpt = optArg ? nodesToPlainText(optArg.content ?? []) : undefined;
  const specRaw = printRaw(getLastMandatoryArgNodes(node));
  if (!specRaw.trim()) return '';

  const parsed = parseIndexSpec(specRaw, groupOpt, ctx.project.macros);
  // Skip makeindex page-range closing markers `|)` since `|(` already anchors the section start
  if (parsed.range === 'end') return '';
  const attrs = formatJsxAttrs({
    term: parsed.term,
    subterm: parsed.subterm,
    display: parsed.display !== parsed.term ? parsed.display : undefined,
    sortKey: parsed.sortKey !== parsed.term ? parsed.sortKey : undefined,
    group: parsed.group,
    see: parsed.see,
  });
  return `<IndexMark${attrs} />`;
}

/**
 * Render a `problemset` environment into `<ProblemSet section="...">` containing `<ExerciseItem>`s,
 * preserving `\label{...}` on `\item`s!
 */
function renderProblemSetEnv(node: any, ctx: ConversionContext): string {
  const items: Array<{ rawLabel?: string; nodes: any[]; line?: number }> = [];
  let current: { rawLabel?: string; nodes: any[]; line?: number } | null = null;

  for (const child of node.content ?? []) {
    if (child.type === 'macro' && child.content === 'item') {
      current = { nodes: [], line: child.position?.start?.line };
      items.push(current);
      continue;
    }
    if (current) {
      current.nodes.push(child);
    }
  }

  const sectionCode =
    ctx.page.section ??
    (ctx.page.chapter !== undefined ? String(ctx.page.chapter) : undefined);

  const prevDepth = ctx.listDepth;
  ctx.listDepth = prevDepth + 1;
  const renderedItems: string[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const numStr = String(i + 1);

    // Check for leading `\label{...}` inside the item
    let rawLabel: string | undefined;
    const bodyNodes: any[] = [];
    for (let k = 0; k < item.nodes.length; k++) {
      const n = item.nodes[k];
      if (!rawLabel && n.type === 'macro' && n.content === 'label') {
        const lbl = nodesToPlainText(getLastMandatoryArgNodes(n));
        if (lbl) {
          rawLabel = lbl;
          continue;
        }
      }
      bodyNodes.push(n);
    }

    const itemAttrs = formatJsxAttrs({
      id: rawLabel ? normalizeLabelId(rawLabel) : undefined,
      rawLabel: rawLabel && rawLabel !== normalizeLabelId(rawLabel) ? rawLabel : undefined,
      number: numStr,
    });
    const itemBody = ctx.renderNodes(bodyNodes, { trim: true });
    renderedItems.push(`<ExerciseItem${itemAttrs}>\n\n${itemBody}\n\n</ExerciseItem>`);
  }
  ctx.listDepth = prevDepth;

  const optArg = node.args?.find((a: any) => a.openMark === '[');
  const optTitle = node.env === 'problemset' && optArg?.content?.length
    ? ctx.renderNodes(optArg.content, { inline: true, trim: true })
    : undefined;
  const setAttrs = formatJsxAttrs({ section: sectionCode, title: optTitle });
  return `\n\n<ProblemSet${setAttrs}>\n\n${renderedItems.join('\n\n')}\n\n</ProblemSet>\n\n`;
}

/**
 * Layer 2: Handle ElegantBook environments (`theorem`, `definition`, `proof`, `solution`, `introduction`, `change`, `problemset`, etc.).
 */
export function handleElegantBookEnvironment(node: any, ctx: ConversionContext): string | null {
  const env: string = node.env;
  const line = node.position?.start?.line;

  // Chapter summary list (`\begin{introduction}[可选标题] \item ... \end{introduction}`)
  if (env === 'introduction') {
    const optArg = node.args?.find((a: any) => a.openMark === '[');
    const title = optArg?.content?.length
      ? ctx.renderNodes(optArg.content, { inline: true, trim: true })
      : '本章提要';
    const listMd = renderListEnv(node, false, ctx).trim();
    const attrs = formatJsxAttrs({ label: title });
    return `\n\n<Remark${attrs}>\n\n${listMd}\n\n</Remark>\n\n`;
  }

  // Changelog bullet list (`\begin{change} \item ... \end{change}`)
  if (env === 'change') {
    return renderListEnv(node, false, ctx);
  }

  // Proof, Proof*, and Solution
  if (env === 'proof' || env === 'proof*' || env === 'solution') {
    const isStarred = env === 'proof*';
    const isSolution = env === 'solution';
    const { titleNodes, rawLabel, bodyNodes } = extractElegantBoxHeader(node, undefined, true);
    const { cleanNodes, indexMacros } = separateIndexMacrosFromTitle(titleNodes);

    const hasTitle = cleanNodes.some((n) => n.type !== 'whitespace' && n.type !== 'comment');
    const titleRendered = hasTitle ? ctx.renderNodes(cleanNodes, { inline: true, trim: true }) : '';
    const richTitle = hasTitle && (hasRichTitleContent(cleanNodes) || /<[A-Za-z]/.test(titleRendered));

    const idxPrefix = indexMacros.map((m) => renderIndexMacro(m, ctx)).filter(Boolean).join('');
    let body = ctx.renderNodes(bodyNodes, { trim: true });

    // Unify proof* + \qedsinglesymbol with standard <Proof> so all proofs share identical QED styling
    const qedInlineRe = /<span className="eb-proof__qed-inline"[^>]*>■<\/span>/g;
    const hadInlineQed = qedInlineRe.test(body);
    if (isStarred && hadInlineQed) {
      body = body.replace(qedInlineRe, '').replace(/[ \t]+\n/g, '\n').trim();
    }

    const attrs = formatJsxAttrs({
      id: rawLabel ? normalizeLabelId(rawLabel) : undefined,
      rawLabel: rawLabel && rawLabel !== normalizeLabelId(rawLabel) ? rawLabel : undefined,
      label: isSolution ? '解' : undefined,
      title: hasTitle && !richTitle ? titleRendered : undefined,
      qed: isSolution || (isStarred && !hadInlineQed) ? false : undefined,
    });

    const titleSlot = hasTitle && richTitle ? `<Fragment slot="title">${titleRendered}</Fragment>\n\n` : '';
    const fullBody = idxPrefix ? `${idxPrefix}\n\n${body}` : body;

    return `\n\n<Proof${attrs}>\n${titleSlot}${fullBody}\n\n</Proof>\n\n`;
  }

  // ProblemSet (or top-level enumerate on an exercises page when enabled by profile)
  if (
    env === 'problemset' ||
    (env === 'enumerate' &&
      Boolean(ctx.profile.allowBareEnumerateExercises) &&
      ctx.page.role === 'exercises' &&
      ctx.listDepth === 0)
  ) {
    return renderProblemSetEnv(node, ctx);
  }

  // Theorem-like & ElegantBook box environments
  const mapping = ELEGANT_ENV_MAP[env];
  if (mapping) {
    const baseName = env.replace(/\*$/, '');
    const customDef = ctx.project.theoremDefs.get(baseName);
    const prefix = customDef?.prefix ?? mapping.defaultPrefix;
    const isStarred = env.endsWith('*');

    const { titleNodes, rawLabel, bodyNodes } = extractElegantBoxHeader(node, prefix, isStarred);
    const { cleanNodes, indexMacros } = separateIndexMacrosFromTitle(titleNodes);

    const hasTitle = cleanNodes.some((n) => n.type !== 'whitespace' && n.type !== 'comment');
    const titleRendered = hasTitle ? ctx.renderNodes(cleanNodes, { inline: true, trim: true }) : '';
    const richTitle = hasTitle && (hasRichTitleContent(cleanNodes) || /<[A-Za-z]/.test(titleRendered));

    // Check if an unnumbered starred variant of a normally numbered environment
    const needsAutoNumberFalse =
      isStarred && mapping.kind !== 'special' && mapping.kind !== 'remark' && mapping.kind !== 'hint' && mapping.kind !== 'stepbox';

    const attrs = formatJsxAttrs({
      id: rawLabel ? normalizeLabelId(rawLabel) : undefined,
      rawLabel: rawLabel && rawLabel !== normalizeLabelId(rawLabel) ? rawLabel : undefined,
      label: mapping.defaultLabel,
      title: hasTitle && !richTitle ? titleRendered : undefined,
      autoNumber: needsAutoNumberFalse ? false : undefined,
    });

    if (line) ctx.sourceBlocks.push({
      tag: mapping.tag, line, id: rawLabel ? normalizeLabelId(rawLabel) : undefined, rawLabel,
    });
    const idxPrefix = indexMacros.map((m) => renderIndexMacro(m, ctx)).filter(Boolean).join('');
    const body = ctx.renderNodes(bodyNodes, { trim: true });
    const titleSlot = hasTitle && richTitle ? `<Fragment slot="title">${titleRendered}</Fragment>\n\n` : '';
    const fullBody = idxPrefix ? `${idxPrefix}\n\n${body}` : body;

    return `\n\n<${mapping.tag}${attrs}>\n${titleSlot}${fullBody}\n\n</${mapping.tag}>\n\n`;
  }

  return null;
}

/**
 * Layer 2: Handle ElegantBook macros (`\index`, `\qedsinglesymbol`, etc.).
 */
export function handleElegantBookMacro(node: any, ctx: ConversionContext): string | null {
  const cmd: string = node.content;

  if (cmd === 'index') {
    return renderIndexMacro(node, ctx);
  }

  if (cmd === 'qedsinglesymbol') {
    return '<span className="eb-proof__qed-inline" aria-label="证毕" title="证毕">■</span>';
  }

  return null;
}
