import type {
  BookConfig,
  BookManifest,
  BookPageInput,
  BookPageNode,
  BookPageRole,
  BookTocChapterGroup,
  BookTocPartGroup,
} from './types.js';

const ROLE_WEIGHT: Record<BookPageRole, number> = {
  cover: 0,
  frontmatter: 10,
  part: 20,
  chapter: 30,
  section: 40,
  exercises: 50,
  backmatter: 90,
};

/**
 * Natural alphanumeric comparison for section strings ("1A" < "1B", "2.1" < "2.10").
 */
export function compareNatural(a: string, b: string): number {
  const re = /(\d+|\D+)/g;
  const pa = a.match(re) ?? [];
  const pb = b.match(re) ?? [];
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const xa = pa[i];
    const xb = pb[i];
    if (xa === undefined) return -1;
    if (xb === undefined) return 1;
    const na = /^\d+$/.test(xa) ? Number(xa) : null;
    const nb = /^\d+$/.test(xb) ? Number(xb) : null;
    if (na !== null && nb !== null) {
      if (na !== nb) return na - nb;
    } else {
      const cmp = xa.localeCompare(xb, 'zh-CN');
      if (cmp !== 0) return cmp;
    }
  }
  return 0;
}

export function inferPageRole(input: BookPageInput): BookPageRole {
  if (input.frontmatter.role) return input.frontmatter.role;
  const id = input.pageId.toLowerCase();
  if (id === 'index' || id === 'cover') return 'cover';
  if (id.includes('preface') || id.includes('about') || id.includes('acknowledg')) return 'frontmatter';
  if (id.includes('exercise')) return 'exercises';
  if (id.includes('credit') || id.includes('appendix') || id.includes('index-')) return 'backmatter';
  if (input.frontmatter.section) return 'section';
  if (input.frontmatter.chapter !== undefined) return 'chapter';
  if (input.frontmatter.part !== undefined) return 'part';
  return 'section';
}

export function bookBase(bookId: string): string {
  return process.env.SITE_BOOK === bookId && process.env.SITE_BOOK_PATH
    ? process.env.SITE_BOOK_PATH : `/books/${bookId}/`;
}

export function buildPageRoute(bookId: string, pageId: string): string {
  const cleanId = pageId.replace(/^\/+|\/+$/g, '').replace(/\/index$/i, '');
  if (!cleanId || cleanId.toLowerCase() === 'index') {
    return bookBase(bookId);
  }
  return bookBase(bookId) + cleanId + "/";
}

export function compareBookPages(
  a: BookPageNode & { _explicitOrder?: number },
  b: BookPageNode & { _explicitOrder?: number },
  explicitOrderMap?: Map<string, number>,
): number {
  if (explicitOrderMap) {
    const ia = explicitOrderMap.get(a.pageId);
    const ib = explicitOrderMap.get(b.pageId);
    if (ia !== undefined && ib !== undefined && ia !== ib) return ia - ib;
    if (ia !== undefined && ib === undefined) return -1;
    if (ia === undefined && ib !== undefined) return 1;
  }

  // Primary: explicit numeric order when defined
  if (a._explicitOrder !== undefined && b._explicitOrder !== undefined) {
    if (a._explicitOrder !== b._explicitOrder) return a._explicitOrder - b._explicitOrder;
  } else if (a._explicitOrder !== undefined) {
    return -1;
  } else if (b._explicitOrder !== undefined) {
    return 1;
  }

  // Secondary: frontmatter < body < backmatter
  const groupWeight = (role: BookPageRole) => {
    if (role === 'cover') return 0;
    if (role === 'frontmatter') return 1;
    if (role === 'backmatter') return 3;
    return 2;
  };
  const ga = groupWeight(a.role);
  const gb = groupWeight(b.role);
  if (ga !== gb) return ga - gb;

  // Tertiary: part -> chapter -> section -> role weight
  const pa = a.part ?? 0;
  const pb = b.part ?? 0;
  if (pa !== pb) return pa - pb;

  const ca = a.chapter ?? 0;
  const cb = b.chapter ?? 0;
  if (ca !== cb) return ca - cb;

  if (a.section && b.section) {
    const sc = compareNatural(a.section, b.section);
    if (sc !== 0) return sc;
  } else if (a.section && !b.section) {
    return 1; // chapter landing page comes before its sections
  } else if (!a.section && b.section) {
    return -1;
  }

  if (ROLE_WEIGHT[a.role] !== ROLE_WEIGHT[b.role]) {
    return ROLE_WEIGHT[a.role] - ROLE_WEIGHT[b.role];
  }

  return compareNatural(a.pageId, b.pageId);
}

export function buildBookManifest(config: BookConfig, inputs: BookPageInput[]): BookManifest {
  const explicitOrderMap = config.tocOrder
    ? new Map(config.tocOrder.map((id, idx) => [id, idx]))
    : undefined;

  const nodes: Array<BookPageNode & { _explicitOrder?: number }> = inputs.map((input, idx) => {
    const fm = input.frontmatter;
    const role = inferPageRole(input);
    const rawLabels = [...(fm.rawLabels ?? [])];
    if (fm.label && !rawLabels.includes(fm.label)) {
      rawLabels.unshift(fm.label);
    }

    return {
      pageId: input.pageId,
      bookId: config.id,
      route: buildPageRoute(config.id, input.pageId),
      role,
      title: fm.title,
      description: fm.description,
      part: fm.part,
      chapter: fm.chapter,
      section: fm.section,
      order: fm.order ?? idx,
      _explicitOrder: fm.order,
      label: fm.label,
      rawLabels,
      tocDepth: fm.tocDepth ?? 3,
      print: fm.print ?? true,
      sourceFile: fm.sourceFile,
    };
  });

  nodes.sort((a, b) => compareBookPages(a, b, explicitOrderMap));
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i]._explicitOrder === undefined) {
      nodes[i].order = i + 1;
    }
    delete nodes[i]._explicitOrder;
  }

  // Normalize sequential order and link prev/next (skipping cover if present)
  const readable = nodes.filter((n) => n.role !== 'cover');
  for (let i = 0; i < readable.length; i++) {
    readable[i].prevPageId = i > 0 ? readable[i - 1].pageId : undefined;
    readable[i].nextPageId = i + 1 < readable.length ? readable[i + 1].pageId : undefined;
  }

  const byPageId: Record<string, BookPageNode> = {};
  for (const node of nodes) {
    byPageId[node.pageId] = node;
  }

  const frontmatterPages: BookPageNode[] = [];
  const backmatterPages: BookPageNode[] = [];
  const partMap = new Map<number | undefined, BookTocPartGroup>();

  for (const node of readable) {
    if (node.role === 'frontmatter') {
      frontmatterPages.push(node);
      continue;
    }
    if (node.role === 'backmatter') {
      backmatterPages.push(node);
      continue;
    }

    const partKey = node.part;
    let partGroup = partMap.get(partKey);
    if (!partGroup) {
      partGroup = { part: partKey, chapters: [] };
      partMap.set(partKey, partGroup);
    }

    if (node.role === 'part') {
      partGroup.partPage = node;
      continue;
    }

    let chGroup: BookTocChapterGroup | undefined = partGroup.chapters.find(
      (c) => c.chapter === node.chapter,
    );
    if (!chGroup) {
      chGroup = { chapter: node.chapter, pages: [] };
      partGroup.chapters.push(chGroup);
    }

    if (node.role === 'chapter' && !chGroup.chapterPage) {
      chGroup.chapterPage = node;
    } else {
      chGroup.pages.push(node);
    }
  }

  return {
    bookId: config.id,
    config,
    pages: nodes,
    byPageId,
    frontmatterPages,
    parts: Array.from(partMap.values()),
    backmatterPages,
  };
}
