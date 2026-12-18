interface RenderOptions {
  figureAlt?: (pageId: string, src: string) => string | undefined;
  compactHeaders?: boolean;
}

const options = import.meta.glob<RenderOptions>('../books/*/render.ts', { eager: true, import: 'default' });

const settings = import.meta.glob<RenderOptions>('../books/*/render.json', { eager: true, import: 'default' });
const figures = import.meta.glob<RenderOptions['figureAlt']>('../books/*/accessibility/figure-alt.ts', { eager: true, import: 'figureAlt' });

export function bookOptions(id?: string): RenderOptions {
  return options[`../books/${id}/render.ts`] ?? {
    ...settings[`../books/${id}/render.json`],
    figureAlt: figures[`../books/${id}/accessibility/figure-alt.ts`],
  };
}
