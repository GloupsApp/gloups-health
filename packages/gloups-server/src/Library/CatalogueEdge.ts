import type * as Cloudflare from '@alchemy.run/cloudflare';
import { CatalogueNotBuilt, EdgeApi, ImageNotFound } from '@gloups/contracts';
import { Effect, Stream } from 'effect';
import { HttpServerResponse } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { OfflineCatalogue } from './OfflineCatalogue.ts';
import { ProductImages } from './ProductImages.ts';

/**
 * A file kept gzipped, sent as it is and declared so: the phone's own HTTP
 * inflates it. `manual` tells Cloudflare that it is, or it would be gzipped twice.
 */
const gzipped = Effect.fnUntraced(function* (
  open: Effect.Effect<Cloudflare.R2.ObjectBody | null>,
  contentType: string,
) {
  const file = yield* open;
  if (file === null) return yield* CatalogueNotBuilt.make({});
  const init: ResponseInit & { readonly encodeBody: 'manual' } = {
    encodeBody: 'manual',
    headers: {
      'content-type': contentType,
      'content-encoding': 'gzip',
      'cache-control': 'private, max-age=3600',
    },
  };
  return HttpServerResponse.raw(new Response(file.readable ?? Stream.toReadableStream(file.body), init));
});

/** `EdgeApi`'s pictures of products, and the catalogues phones download. */
export const CatalogueEdge = HttpApiBuilder.group(
  EdgeApi,
  'catalogue',
  Effect.fnUntraced(function* (handlers) {
    const images = yield* ProductImages;
    const offline = yield* OfflineCatalogue;
    return handlers
      .handle(
        'image',
        Effect.fnUntraced(function* ({ params, query }) {
          const image = yield* images.open({ barcode: params.code, full: query.size === 'full' });
          if (image === null) return yield* ImageNotFound.make({});
          return HttpServerResponse.stream(image, {
            contentType: 'image/jpeg',
            headers: { 'cache-control': 'public, max-age=2592000, immutable' },
          });
        }),
      )
      .handle('file', ({ query }) => gzipped(offline.openCatalogue(query.country), 'application/vnd.sqlite3'))
      .handle('changes', ({ query }) => gzipped(offline.openChanges(query.country), 'application/json'));
  }),
);
