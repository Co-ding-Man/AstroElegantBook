declare namespace App {
  interface Locals {
    bookContext?: import('./lib/bookRuntime').BookRenderContext;
  }
}

declare module 'virtual:book-readers' {
  export const readers: Record<string, () => Promise<{profile: Function; notes: unknown[]; readingContext: Function}>>;
}
