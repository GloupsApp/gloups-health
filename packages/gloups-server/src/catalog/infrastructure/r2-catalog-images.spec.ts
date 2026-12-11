import { describe, expect, it } from 'bun:test';
import type * as Cloudflare from '@alchemy.run/cloudflare';
import { Effect, Layer, Schema, Stream } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import type { CatalogConfig } from '../../config';
import { Database } from '../../db/database';
import { CatalogImages } from '../application/catalog-images';
import { ImageNotFound } from '../domain/errors';
import { r2CatalogImagesLayer } from './r2-catalog-images';

const config: CatalogConfig = { directory: '/catalog', lookupUserAgent: 'Lookups/1.0', imageUserAgent: 'Images/1.0' };
const BARCODE = '3033710065967';
const THUMBNAIL = 'https://images.openfoodfacts.org/images/products/303/front_fr.12.200.jpg';
const BYTES = new Uint8Array([1, 2, 3]);

function fakeBucket() {
  const store = new Map<string, Uint8Array>();
  const client = {
    get: (key: string) =>
      Effect.sync(() => {
        const bytes = store.get(key);
        return bytes === undefined
          ? null
          : ({ size: bytes.byteLength, body: Stream.make(bytes), bytes: () => Effect.succeed(bytes) } as unknown);
      }),
    put: (key: string, value: Uint8Array) => Effect.sync(() => void store.set(key, value)),
  } as unknown as Cloudflare.R2.ReadWriteBucketClient;
  return { client, store };
}

const database = (imageUrl: string | null) =>
  ({
    query: {
      catalogEntry: { findFirst: () => Effect.succeed(imageUrl === null ? undefined : { imageUrl }) },
      product: { findFirst: () => Effect.undefined },
    },
  }) as unknown as Database['Service'];

class DatabaseDown extends Schema.TaggedError<DatabaseDown, { readonly brand: unique symbol }>()(
  'DatabaseDown',
  {},
) {}

const broken = {
  query: { catalogEntry: { findFirst: () => Effect.fail(DatabaseDown.make()) } },
} as unknown as Database['Service'];

let downloads = 0;
const openFoodFacts = HttpClient.make((request) =>
  Effect.sync(() => {
    downloads += 1;
    return HttpClientResponse.fromWeb(request, new Response(BYTES));
  }),
);

const run = <A, E>(
  bucket: Cloudflare.R2.ReadWriteBucketClient,
  db: Database['Service'],
  use: (images: CatalogImages['Service']) => Effect.Effect<A, E>,
) =>
  CatalogImages.use(use).pipe(
    Effect.provide(
      r2CatalogImagesLayer(config, bucket).pipe(
        Layer.provide(
          Layer.merge(Layer.succeed(Database, db), Layer.succeed(HttpClient.HttpClient, openFoodFacts)),
        ),
      ),
    ),
  );

describe('the catalogue images in R2', () => {
  it('downloads a shot once, then serves it from the bucket', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        downloads = 0;
        const bucket = fakeBucket();

        const first = yield* run(bucket.client, database(THUMBNAIL), (images) => images.open(BARCODE));
        const second = yield* run(bucket.client, database(THUMBNAIL), (images) => images.open(BARCODE));

        expect(first).toEqual({ _tag: 'Bytes', bytes: BYTES });
        expect(second._tag).toBe('Stream');
        expect([...bucket.store.keys()]).toEqual([`images/${BARCODE}.jpg`]);
        expect(downloads).toBe(1);
      }),
    ));

  it('has no image for a barcode without a shot', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const failure = yield* run(fakeBucket().client, database(null), (images) => Effect.flip(images.open(BARCODE)));

        expect(failure).toBeInstanceOf(ImageNotFound);
      }),
    ));

  it('answers no bytes, rather than failing the meal, when the database is down', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const bytes = yield* run(fakeBucket().client, broken, (images) => images.bytes(BARCODE));
        expect(bytes).toBeNull();
      }),
    ));
});
