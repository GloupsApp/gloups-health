import * as Cloudflare from '@alchemy.run/cloudflare';
import { Effect, Layer } from 'effect';
import { dual } from 'effect/Function';
import { HttpClient } from 'effect/http';
import type { CatalogConfig } from '../../config';
import { Database } from '../../db/database';
import { withWorkerRuntime } from '../../infra/worker-runtime';
import { CatalogImages } from '../application/catalog-images';
import { ImageNotFound } from '../domain/errors';
import { catalogImageClient, downloadCatalogImage, noImage } from './catalog-image-download';

const WARM_AT_ONCE = 8;

function objectKey(barcode: string, full: boolean) {
  return full ? `images/${barcode}.full.jpg` : `images/${barcode}.jpg`;
}

function makeR2CatalogImagesLayer(config: CatalogConfig, bucket: Cloudflare.R2.ReadWriteBucketClient) {
  return Layer.effect(
    CatalogImages,
    Effect.gen(function* () {
      const db = yield* Database;
      const http = yield* HttpClient.HttpClient;
      const client = catalogImageClient(http, config);

      const fetchAndCache = Effect.fn('CatalogImages.fetchAndCache')(function* (barcode: string, full: boolean) {
        const body = yield* downloadCatalogImage(db, client, barcode, full);
        if (body === null) return null;
        yield* bucket
          .put(objectKey(barcode, full), body, { httpMetadata: { contentType: 'image/jpeg' } })
          .pipe(withWorkerRuntime, Effect.ignore);
        return body;
      });

      const open = Effect.fn('CatalogImages.open')(function* (barcode: string, full: boolean = false) {
        const cached = yield* bucket
          .get(objectKey(barcode, full))
          .pipe(withWorkerRuntime, Effect.orElseSucceed(() => null));
        if (cached !== null) {
          return { _tag: 'Stream' as const, stream: cached.body, contentLength: cached.size };
        }
        const downloaded = yield* fetchAndCache(barcode, full).pipe(Effect.orDie);
        if (downloaded === null) return yield* ImageNotFound.make();
        return { _tag: 'Bytes' as const, bytes: downloaded };
      });

      const bytes = Effect.fn('CatalogImages.bytes')(function* (barcode: string) {
        const cached = yield* bucket
          .get(objectKey(barcode, false))
          .pipe(withWorkerRuntime, Effect.orElseSucceed(() => null));
        if (cached !== null) {
          return yield* cached.bytes().pipe(Effect.orElseSucceed(() => null));
        }
        return yield* fetchAndCache(barcode, false).pipe(Effect.orElseSucceed(() => null));
      });

      const warm = (barcodes: string[]) =>
        Cloudflare.waitUntil(
          Effect.forEach(
            barcodes,
            (code) =>
              bucket.head(objectKey(code, false)).pipe(
                withWorkerRuntime,
                Effect.orElseSucceed(() => null),
                Effect.flatMap((existing) =>
                  existing === null ? fetchAndCache(code, false).pipe(Effect.asVoid) : Effect.void,
                ),
                Effect.catch(() => noImage(code)),
              ),
            { concurrency: WARM_AT_ONCE, discard: true },
          ),
        ).pipe(withWorkerRuntime);

      return CatalogImages.of({ open, bytes, warm });
    }),
  );
}

type R2CatalogImagesLayer = ReturnType<typeof makeR2CatalogImagesLayer>;

/**
 * R2-backed packaging image cache for Cloudflare Workers. Pulls from Open Food
 * Facts on first miss and caches the JPEG in the EU catalog bucket.
 */
export const r2CatalogImagesLayer: {
  (bucket: Cloudflare.R2.ReadWriteBucketClient): (config: CatalogConfig) => R2CatalogImagesLayer;
  (config: CatalogConfig, bucket: Cloudflare.R2.ReadWriteBucketClient): R2CatalogImagesLayer;
} = dual(2, makeR2CatalogImagesLayer);
