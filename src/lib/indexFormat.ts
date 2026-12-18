import { toDomAnchor, type IndexEntry, type IndexOccurrence } from '@eb/book-core';
import { stripLatexForPlainText } from './katexInline';

const PINYIN_COLLATOR = new Intl.Collator('zh-CN-u-co-pinyin', {
  sensitivity: 'base',
  numeric: true,
});

// Standard ICU zh-CN-u-co-pinyin initial letter boundaries (23 pinyin initials)
const PINYIN_BOUNDARIES: ReadonlyArray<[string, string]> = [
  ['A', '阿'],
  ['B', '八'],
  ['C', '嚓'],
  ['D', '哒'],
  ['E', '妸'],
  ['F', '发'],
  ['G', '旮'],
  ['H', '铪'],
  ['J', '丌'],
  ['K', '咔'],
  ['L', '垃'],
  ['M', '妈'],
  ['N', '拿'],
  ['O', '噢'],
  ['P', '趴'],
  ['Q', '七'],
  ['R', '呥'],
  ['S', '仨'],
  ['T', '他'],
  ['W', '哇'],
  ['X', '夕'],
  ['Y', '丫'],
  ['Z', '帀'],
];

export const ALPHABET_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export interface GroupedPageRef {
  pageId: string;
  sectionLabel: string;
  pageTitlePlain: string;
  items: Array<{
    route: string;
    anchor: string;
    ordinal: number;
  }>;
}

export interface MainIndexParentNode {
  term: string;
  anchorId: string;
  sortKey: string;
  directOccurrences: IndexOccurrence[];
  see?: string;
  seeTargetAnchor?: string;
  subterms: IndexEntry[];
}

export interface MainIndexLetterGroup {
  letter: string;
  anchorId: string;
  entries: MainIndexParentNode[];
}

/**
 * Determine A–Z (or `#`) initial letter for a main-index sort key using ICU Pinyin collation.
 */
export function getPinyinInitialLetter(sortKey: string): string {
  const cleaned = sortKey
    .replace(/^[\s$《“"'(\[【]+/, '')
    .replace(/^\\(?:mathbf|mathcal|mathbb|mathrm|text|operatorname)\{/, '')
    .trim();
  if (!cleaned) return '#';
  const first = cleaned[0];
  if (/[a-zA-Z]/.test(first)) return first.toUpperCase();
  if (/[\u4e00-\u9fff]/.test(first)) {
    let letter = 'A';
    for (const [ltr, anchor] of PINYIN_BOUNDARIES) {
      if (PINYIN_COLLATOR.compare(first, anchor) >= 0) {
        letter = ltr;
      } else {
        break;
      }
    }
    return letter;
  }
  return '#';
}

/**
 * Group occurrences by page (preserving reading order) so repeated hits on the
 * same page render as compact `3B ② ③` chips instead of noisy `3B, 3B, 3B`.
 */
export function groupOccurrencesByPage(occurrences: IndexOccurrence[]): GroupedPageRef[] {
  const byPage = new Map<string, GroupedPageRef>();
  for (const occ of occurrences) {
    let group = byPage.get(occ.pageId);
    if (!group) {
      group = {
        pageId: occ.pageId,
        sectionLabel: occ.sectionLabel,
        pageTitlePlain: stripLatexForPlainText(occ.pageTitle),
        items: [],
      };
      byPage.set(occ.pageId, group);
    }
    group.items.push({
      route: occ.route,
      anchor: occ.anchor,
      ordinal: group.items.length + 1,
    });
  }
  return Array.from(byPage.values());
}

/**
 * Convert flat `IndexEntry[]` into a hierarchical A–Z Pinyin-grouped index tree
 * with nested subterms and resolved `see` cross-links.
 */
export function buildMainIndexGroups(entries: IndexEntry[]): {
  groups: MainIndexLetterGroup[];
  parentCount: number;
  subtermCount: number;
  hasTildeConvention: boolean;
} {
  const parents = new Map<string, MainIndexParentNode>();
  let subtermCount = 0;
  let hasTildeConvention = false;

  for (const entry of entries) {
    const parentSortKey = entry.sortKey.split('!')[0]?.trim() || entry.term;
    let node = parents.get(entry.term);
    if (!node) {
      node = {
        term: entry.term,
        anchorId: `term-${toDomAnchor(entry.term)}`,
        sortKey: parentSortKey,
        directOccurrences: [],
        subterms: [],
      };
      parents.set(entry.term, node);
    }

    if (entry.subterm) {
      subtermCount += 1;
      if (entry.display.includes('\\sim') || entry.display.includes('~')) {
        hasTildeConvention = true;
      }
      node.subterms.push(entry);
    } else {
      if (entry.see && !node.see) {
        node.see = entry.see;
      }
      if (entry.occurrences.length > 0) {
        node.directOccurrences.push(...entry.occurrences);
      }
    }
  }

  // Resolve `另见` target anchors if target term exists in the index
  const termToAnchor = new Map<string, string>();
  for (const node of parents.values()) {
    termToAnchor.set(node.term, node.anchorId);
    // Also map Chinese-only stem before `（...）` for resilient matching
    const stem = node.term.replace(/（[^）]*）\s*$/, '').trim();
    if (stem && !termToAnchor.has(stem)) {
      termToAnchor.set(stem, node.anchorId);
    }
  }

  const byLetter = new Map<string, MainIndexParentNode[]>();
  for (const node of parents.values()) {
    if (node.see) {
      const seeStem = node.see.replace(/（[^）]*）\s*$/, '').trim();
      node.seeTargetAnchor = termToAnchor.get(node.see) ?? termToAnchor.get(seeStem);
    }
    node.subterms.sort((a, b) => {
      const sa = a.sortKey.split('!').slice(1).join('!') || a.display;
      const sb = b.sortKey.split('!').slice(1).join('!') || b.display;
      return PINYIN_COLLATOR.compare(sa, sb);
    });

    const letter = getPinyinInitialLetter(node.sortKey);
    const list = byLetter.get(letter) ?? [];
    list.push(node);
    byLetter.set(letter, list);
  }

  const letters = Array.from(byLetter.keys()).sort((a, b) => {
    if (a === '#') return 1;
    if (b === '#') return -1;
    return a.localeCompare(b, 'en');
  });

  const groups: MainIndexLetterGroup[] = letters.map((letter) => {
    const list = byLetter.get(letter) ?? [];
    list.sort((a, b) => PINYIN_COLLATOR.compare(a.sortKey, b.sortKey));
    return {
      letter,
      anchorId: letter === '#' ? 'letter-other' : `letter-${letter}`,
      entries: list,
    };
  });

  return {
    groups,
    parentCount: parents.size,
    subtermCount,
    hasTildeConvention,
  };
}
