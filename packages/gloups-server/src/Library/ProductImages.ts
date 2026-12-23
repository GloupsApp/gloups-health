import * as Cloudflare from '@alchemy.run/cloudflare';
import { RuntimeContext } from 'alchemy';
import { Context, Effect, Layer, Stream } from 'effect';
import { HttpClient } from 'effect/http';
import { CatalogBucket } from './CatalogBucket.ts';
import { LibraryDb } from './LibraryDb.ts';
import type { CatalogBucketClient } from './OfflineCatalogue.ts';
import { askingOpenFoodFacts, fetchImage } from './OpenFoodFacts.ts';

export interface ProductImagesParts {
  readonly bucket: CatalogBucketClient;
  readonly http: HttpClient.HttpClient;
  /** Where the picture of a product is found outside, when it has one. */
  readonly addressOf: (barcode: string) => Effect.Effect<string | null, never, RuntimeContext>;
}

/** Pictures of packaging, kept in our bucket once someone has asked for them. */
export class ProductImages extends Context.Service<
  ProductImages,
  {
    /** The thumbnail, or the `full` picture. Null when there is none to be had. */
    open(image: { readonly barcode: string; readonly full: boolean }): Effect.Effect<Stream.Stream<Uint8Array, Cloudflare.R2.R2Error> | null>;
  }
>()('@gloups/server/Library/ProductImages') {
  static readonly layer = Layer.effect(
    ProductImages,
    Effect.gen(function* () {
      const bucket = yield* Cloudflare.R2.ReadWriteBucket(CatalogBucket);
      const db = yield* Cloudflare.D1.QueryDatabase(LibraryDb);
      const http = yield* HttpClient.HttpClient;
      const address = db.prepare(
        `SELECT coalesce(
           (SELECT nullif("imageUrl", '') FROM entry WHERE barcode = ?1),
           (SELECT nullif(json_extract(stored, '$.product.imageUrl'), '') FROM product WHERE barcode = ?1)
         ) AS address`,
      );
      return yield* productImagesIn({
        bucket,
        http,
        addressOf: (barcode) => address.bind(barcode).first<string>('address'),
      });
    }),
  );
}

export const productImagesIn = Effect.fnUntraced(function* ({ bucket, http, addressOf }: ProductImagesParts) {
  // Bindings ask for the runtime in their types alone.
  const runtime = yield* Layer.build(RuntimeContext.phantom);
  const client = askingOpenFoodFacts(http);

  return ProductImages.of({
    open: Effect.fn('ProductImages.open')(function* ({ barcode, full }) {
      const key = full ? `images/${barcode}.full.jpg` : `images/${barcode}.jpg`;
      // The bucket only saves a trip: when it does not answer, the picture is fetched again.
      const kept = yield* bucket.get(key).pipe(Effect.orElseSucceed(() => null));
      if (kept !== null) return kept.body;

      const address = yield* addressOf(barcode);
      if (address === null) return null;
      const image = yield* fetchImage(client, address, full);
      if (image === null) return null;
      yield* bucket.put(key, image, { httpMetadata: { contentType: 'image/jpeg' } }).pipe(Effect.ignore);
      return Stream.make(image);
    }, Effect.provideContext(runtime)),
  });
});
