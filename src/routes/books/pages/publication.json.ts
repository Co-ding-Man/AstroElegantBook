import { bookParam } from '../../../lib/siteConfig';
import type { APIRoute } from 'astro';
import { getActiveBookIds } from '../../../lib/bookRuntime';

export function getStaticPaths() {
  const files = import.meta.glob('../../../books/*/publication/metadata.json', { eager: true, import: 'default' });
  return getActiveBookIds().flatMap(book => {
    const publication = files[`../../../books/${book}/publication/metadata.json`];
    return publication ? [{ params: { book: bookParam(book) }, props: { publication } }] : [];
  });
}

export const GET: APIRoute = ({ props }) => Response.json(props.publication);
