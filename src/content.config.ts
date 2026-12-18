import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const books = defineCollection({
  loader: glob({ pattern: (process.env.SITE_BOOK ? process.env.SITE_BOOK + '/' : '') + '**/*.{md,mdx}', base: './src/content/books' }),
  schema: z.object({
    title: z.string().trim().min(1),
    description: z.string().optional(),
    book: z.string().trim().min(1).optional(),
    role: z
      .enum(['cover', 'frontmatter', 'part', 'chapter', 'section', 'exercises', 'backmatter'])
      .optional(),
    part: z.number().int().positive().optional(),
    chapter: z.number().int().nonnegative().optional(),
    section: z.string().trim().min(1).optional(),
    order: z.number().int().optional(),
    label: z.string().trim().min(1).optional(),
    rawLabels: z.array(z.string()).optional(),
    tocDepth: z.number().int().min(1).max(6).optional(),
    print: z.boolean().optional(),
    sourceFile: z.string().optional(),
  }),
});

export const collections = { books };
