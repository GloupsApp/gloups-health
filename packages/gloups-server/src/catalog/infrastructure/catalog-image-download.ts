import { Data, Effect } from 'effect';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';
import type { CatalogConfig } from '../../config';
import type { Database } from '../../db/database';

const FETCH_TIMEOUT = '20 seconds';
/**
 * The export writes images.openfoodfacts.org, which serves a seven kilobyte
 * thumbnail in fourteen seconds. The same path on their CDN answers in a
 * sixth of a second.
 */
const SLOW_HOST = 'https://images.openfoodfacts.org/';
const FAST_HOST = 'https://static.openfoodfacts.org/';

export class ImageDownloadError extends Data.TaggedError('ImageDownloadError')<{
  readonly cause: unknown;
}> {}

export function noImage(barcode: string) {
  return Effect.logWarning(`no image for ${barcode}`).pipe(Effect.annotateLogs('component', 'CatalogImages'));
}

export function catalogImageClient(http: HttpClient.HttpClient, config: CatalogConfig) {
  return HttpClient.mapRequest(http, HttpClientRequest.setHeader('user-agent', config.imageUserAgent));
}

/** Resolves a barcode's image URL from Drizzle and downloads its JPEG bytes from Open Food Facts. */
export const downloadCatalogImage = Effect.fn('CatalogImages.downloadBytes')(function* (
  db: Database['Service'],
  client: HttpClient.HttpClient,
  barcode: string,
  full: boolean,
) {
  const entry = yield* db.query.catalogEntry.findFirst({
    where: { barcode },
    columns: { imageUrl: true },
  });
  const thumbnail =
    entry?.imageUrl ??
    (yield* db.query.product.findFirst({
      where: { barcode },
      columns: { imageUrl: true },
    }))?.imageUrl ??
    null;
  if (!thumbnail) return null;

  // Open Food Facts names every cut of a shot alike and ends it with its size.
  const source = full ? thumbnail.replace(/\.(100|200|400)\.jpg$/, '.full.jpg') : thumbnail;
  const onFailure = (cause: unknown) => new ImageDownloadError({ cause });
  return yield* client.get(source.replace(SLOW_HOST, FAST_HOST)).pipe(
    Effect.flatMap(
      HttpClientResponse.matchStatus({
        '2xx': (response) => Effect.map(response.arrayBuffer, (array) => new Uint8Array(array)),
        orElse: () => Effect.succeed(null),
      }),
    ),
    Effect.timeout(FETCH_TIMEOUT),
    Effect.mapBoth({
      onFailure,
      onSuccess: (body) => (body === null || body.byteLength === 0 ? null : body),
    }),
    Effect.catch(() => noImage(barcode).pipe(Effect.as(null))),
  );
});
