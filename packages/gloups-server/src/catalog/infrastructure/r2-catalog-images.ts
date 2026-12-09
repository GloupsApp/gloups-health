import * as Cloudflare from '@alchemy.run/cloudflare';
import { type BaseRuntimeContext, RuntimeContext } from 'alchemy/RuntimeContext';
import { Data, Effect, Layer } from 'effect';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';
import type { CatalogConfig } from '../../config';
import { Database } from '../../db/database';
import { CatalogImages } from '../application/catalog-images';
import { ImageNotFound } from '../domain/errors';

const FETCH_TIMEOUT = '20 seconds';
const SLOW_HOST = 'https://images.openfoodfacts.org/';
const FAST_HOST = 'https://static.openfoodfacts.org/';
const WARM_AT_ONCE = 8;
const runtimeContext = {} as BaseRuntimeContext;

class ImageDownloadError extends Data.TaggedError('ImageDownloadError')<{
  readonly cause: unknown;
}> {}

function noImage(barcode: string) {
  return Effect.logWarning(`no image for ${barcode}`).pipe(Effect.annotateLogs('component', 'CatalogImages'));
}

function objectKey(barcode: string, full: boolean) {
  return full ? `images/${barcode}.full.jpg` : `images/${barcode}.jpg`;
}

/**
 * R2-backed packaging image cache for Cloudflare Workers. Pulls from Open Food
 * Facts on first miss and caches the JPEG in the EU catalog bucket.
 */
export function r2CatalogImagesLayer(
  config: CatalogConfig,
  bucket: Cloudflare.R2.ReadWriteBucketClient,
) {
  return Layer.effect(
    CatalogImages,
    Effect.gen(function* () {
      const db = yield* Database;
      const client = HttpClient.mapRequest(
        yield* HttpClient.HttpClient,
        HttpClientRequest.setHeader('user-agent', config.imageUserAgent),
      );

      const fromProduct = Effect.fn('CatalogImages.fromProduct')(function* (barcode: string) {
        const product = yield* db.query.product.findFirst({
          where: { barcode },
          columns: { imageUrl: true },
        });
        return product?.imageUrl ?? null;
      });

      const fetchAndCache = Effect.fn('CatalogImages.fetchAndCache')(function* (barcode: string, full: boolean) {
        const entry = yield* db.query.catalogEntry.findFirst({
          where: { barcode },
          columns: { imageUrl: true },
        });
        const thumbnail = entry?.imageUrl ?? (yield* fromProduct(barcode));
        if (!thumbnail) return null;

        const source = full ? thumbnail.replace(/\.(100|200|400)\.jpg$/, '.full.jpg') : thumbnail;
        const onFailure = (cause: unknown) => new ImageDownloadError({ cause });
        return yield* Effect.gen(function* () {
          const body = yield* client.get(source.replace(SLOW_HOST, FAST_HOST)).pipe(
            Effect.flatMap(
              HttpClientResponse.matchStatus({
                '2xx': (response) => Effect.map(response.arrayBuffer, (array) => new Uint8Array(array)),
                orElse: () => Effect.succeed(null),
              }),
            ),
            Effect.timeout(FETCH_TIMEOUT),
            Effect.mapError(onFailure),
          );
          if (body === null || body.byteLength === 0) return null;

          yield* bucket
            .put(objectKey(barcode, full), body, { httpMetadata: { contentType: 'image/jpeg' } })
            .pipe(Effect.provideService(RuntimeContext, runtimeContext), Effect.ignore);

          return body;
        }).pipe(Effect.catch(() => noImage(barcode).pipe(Effect.as(null))));
      });

      const open = Effect.fn('CatalogImages.open')(function* (barcode: string, full: boolean = false) {
        const cached = yield* bucket.get(objectKey(barcode, full)).pipe(
          Effect.provideService(RuntimeContext, runtimeContext),
          Effect.orElseSucceed(() => null),
        );
        if (cached !== null) {
          return { _tag: 'Stream' as const, stream: cached.body, contentLength: cached.size };
        }
        const downloaded = yield* fetchAndCache(barcode, full).pipe(Effect.orDie);
        if (downloaded === null) return yield* new ImageNotFound();
        return { _tag: 'Bytes' as const, bytes: downloaded };
      });

      const bytes = Effect.fn('CatalogImages.bytes')(function* (barcode: string) {
        const cached = yield* bucket.get(objectKey(barcode, false)).pipe(
          Effect.provideService(RuntimeContext, runtimeContext),
          Effect.orElseSucceed(() => null),
        );
        if (cached !== null) {
          return yield* cached.bytes().pipe(Effect.orElseSucceed(() => null));
        }
        return yield* fetchAndCache(barcode, false).pipe(Effect.orDie);
      });

      const warm = (barcodes: string[]) =>
        Cloudflare.waitUntil(
          Effect.forEach(
            barcodes,
            (code) =>
              bucket.head(objectKey(code, false)).pipe(
                Effect.provideService(RuntimeContext, runtimeContext),
                Effect.orElseSucceed(() => null),
                Effect.flatMap((existing) =>
                  existing === null ? fetchAndCache(code, false).pipe(Effect.asVoid) : Effect.void,
                ),
                Effect.catch(() => noImage(code)),
              ),
            { concurrency: WARM_AT_ONCE, discard: true },
          ),
        ).pipe(Effect.provideService(RuntimeContext, runtimeContext), Effect.ignore);

      const storedPath = () => Effect.fail(new ImageNotFound());

      return CatalogImages.of({ storedPath, open, bytes, warm });
    }),
  );
}
