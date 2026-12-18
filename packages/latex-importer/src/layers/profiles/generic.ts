import { DEFAULT_MDX_COUNTER_POLICY, type BookConfig } from '@eb/book-core';
import type { LatexProject, ProfileDefinition } from '../../types.js';

export const genericProfile: ProfileDefinition = {
  id: 'generic',
  defaultBookId: 'latex-book',

  buildBookConfig(project: LatexProject, bookId: string): BookConfig {
    return {
      id: bookId,
      title: project.meta.title || bookId,
      subtitle: project.meta.subtitle,
      authors: project.meta.authors,
      translators: project.meta.translators,
      language: 'zh-CN',
      sourceMode: 'latex-imported',
      counterPolicy: DEFAULT_MDX_COUNTER_POLICY,
      tocOrder: project.pages.map((p) => p.pageId),
      links: project.meta.links.length > 0 ? project.meta.links : undefined,
    };
  },
};
