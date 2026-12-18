# AstroElegantBook

[简体中文](README.md)

AstroElegantBook is an open-source framework for building mathematics and academic textbook websites with [Astro](https://astro.build/) and MDX. It supports LaTeX import, numbered mathematical environments, cross-page references, full-text search, and optional Chinese math reading and navigation.

The design draws on [ElegantBook](https://github.com/ElegantLaTeX/ElegantBook) and its LaTeX conventions. This independent project has no official affiliation with Astro or ElegantBook.

Version 0.1.0 is the first public development release. Interfaces may change. Custom macros and numbering conventions may require a book-specific import profile.

## Preview the sample

The original Chinese sample *Exploring Elementary Number Theory* uses tiling and a ring of lights to introduce divisibility, greatest common divisors and congruences. See the [chapters](src/content/books/sample-guide/) and [math reading profile](src/books/sample-guide/accessibility/reading.mjs).

Use Node.js 24, npm and tar. From the source repository, run

```sh
npm ci
npm run build:sample
npm run preview
```

Run `npm run dev` for the bookshelf during development. The search index is generated during a full build.

## Create a standalone site

After installing dependencies in the source repository, choose a new directory and run

```sh
npm run create:site -- ../algebra algebra "Algebra" --reading
cd ../algebra
npm run setup
npm run build
npm run preview
```

Omit `--reading` to use native math without the Chinese reading profile. Edit chapters under `content/` and metadata in `book.config.ts`. Set the site origin and book directories in `site.config.ts`. Set `singleBook` to a book ID for a standalone cover, or to `null` for a bookshelf. Rebuild after changes. Deploy only `dist/`.

## Framework updates

Use the full source tree to create your first site. To update an existing site, keep the versioned framework archive and its matching `framework.lock.json` together. From the site root run `npm run setup -- ../release/framework.lock.json` with the appropriate path, then rebuild. Only use trusted archives, configuration files and manuscripts.

The [author guide](docs/authoring.md), [extension guide](docs/extensions.md) and [contributing guide](CONTRIBUTING.md) are in Chinese. Issues and contributions are welcome in Chinese or English.

## Licenses

The framework and reusable code examples use the [MIT License](LICENSE). Original documentation and sample textbook prose and illustrations use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Suggested credit is “AstroElegantBook contributors, AstroElegantBook, CC BY 4.0”. Link to the source and license and indicate changes. Other textbooks and [third-party components](THIRD_PARTY.md) retain their own terms.
