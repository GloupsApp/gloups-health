import type * as Cloudflare from '@alchemy.run/cloudflare';
import { Array as Arr, Clock, Effect, Layer } from 'effect';
import { dual } from 'effect/Function';
import { SecureRandom } from 'effect/crypto';
import { Hex } from 'effect/encoding';
import { withWorkerRuntime } from '../../../infra/worker-runtime';
import { PhotoStorage } from '../../application/photo-storage';
import { PhotoMissing, PhotoStorageError, THUMBNAIL_WIDTHS } from '../../domain/photo';

function failed(operation: PhotoStorageError['operation']) {
  return (cause: unknown) => PhotoStorageError.make({ operation, cause });
}

const storageLayer = (bucket: Cloudflare.R2.ReadWriteBucketClient, images: Cloudflare.Images.ImagesClient) =>
  Layer.effect(
    PhotoStorage,
    Effect.gen(function* () {
      const random = yield* SecureRandom.SecureRandom;
      const randomHex = (bytes: number) => Effect.map(random.randomBytes(bytes), Hex.encode);

      const save = Effect.fn('PhotoStorage.save')(function* (
        userId: string,
        image: Uint8Array,
        extension: string = 'jpg',
      ) {
        const name = `${yield* Clock.currentTimeMillis}-${yield* randomHex(6)}.${extension}`;
        const key = `${userId}/${name}`;
        yield* bucket
          .put(key, image, { httpMetadata: { contentType: 'image/jpeg' } })
          .pipe(withWorkerRuntime, Effect.mapError(failed('save')));
        return key;
      });

      const read = Effect.fn('PhotoStorage.read')(function* (key: string) {
        const object = yield* bucket.get(key).pipe(withWorkerRuntime, Effect.mapError(failed('read')));
        if (object === null) {
          return yield* PhotoStorageError.make({ operation: 'read', cause: PhotoMissing.make({}) });
        }
        return yield* object.bytes().pipe(Effect.mapError(failed('read')));
      });

      const remove = Effect.fn('PhotoStorage.remove')(function* (key: string) {
        const keys = [key, ...Arr.map(THUMBNAIL_WIDTHS, (width) => `${key}.w${width}.jpg`)];
        yield* bucket.delete(keys).pipe(withWorkerRuntime, Effect.mapError(failed('remove')));
      });

      const removeAll = Effect.fn('PhotoStorage.removeAll')(
        function* (userId: string) {
          const prefix = `${userId}/`;
          let cursor: string | undefined;
          while (true) {
            const listed = yield* bucket
              .list(cursor === undefined ? { prefix } : { prefix, cursor })
              .pipe(withWorkerRuntime);
            const keys = Arr.map(listed.objects, (object) => object.key);
            if (keys.length > 0) {
              yield* bucket.delete(keys).pipe(withWorkerRuntime);
            }
            if (!listed.truncated) break;
            cursor = listed.cursor;
          }
        },
        Effect.mapError(failed('remove')),
      );

      const open = Effect.fn('PhotoStorage.open')(function* (key: string, width?: string) {
        if (width === undefined) {
          const object = yield* bucket.get(key).pipe(withWorkerRuntime, Effect.mapError(failed('read')));
          if (object === null) return yield* PhotoMissing.make({});
          return { _tag: 'Stream' as const, stream: object.body, contentLength: object.size };
        }

        const thumbKey = `${key}.w${width}.jpg`;
        const cached = yield* bucket.get(thumbKey).pipe(withWorkerRuntime, Effect.mapError(failed('read')));
        if (cached !== null) {
          return { _tag: 'Stream' as const, stream: cached.body, contentLength: cached.size };
        }

        const original = yield* bucket.get(key).pipe(withWorkerRuntime, Effect.mapError(failed('read')));
        if (original === null) return yield* PhotoMissing.make({});

        const transformed = yield* images.input(original.body).pipe(
          Effect.map((transformer) => transformer.transform({ width: Number(width), fit: 'scale-down' })),
          Effect.flatMap((transformer) => transformer.output({ format: 'image/jpeg', quality: 80 })),
          Effect.flatMap((result) => result.response),
          // An error page or an empty body cached here would be served as the thumbnail for good.
          Effect.flatMap((response) =>
            response.ok
              ? Effect.tryPromise({ try: () => response.arrayBuffer(), catch: failed('read') }).pipe(
                  Effect.map((buffer) => new Uint8Array(buffer)),
                  Effect.filterOrFail(
                    (bytes) => bytes.byteLength > 0,
                    () => failed('read')(new Error('Images answered an empty body')),
                  ),
                )
              : Effect.fail(failed('read')(new Error(`Images answered ${response.status}`))),
          ),
          withWorkerRuntime,
          Effect.mapError(failed('read')),
        );

        // Cache thumbnail for subsequent reads; a cache write failure should not block delivery.
        yield* bucket
          .put(thumbKey, transformed, { httpMetadata: { contentType: 'image/jpeg' } })
          .pipe(withWorkerRuntime, Effect.ignore);

        return { _tag: 'Bytes' as const, bytes: transformed };
      });

      return PhotoStorage.of({ save, read, remove, removeAll, open });
    }),
  ).pipe(Layer.provide(SecureRandom.layerWebCrypto));

/**
 * Cloudflare R2 + Images implementation of PhotoStorage. Originals live under
 * `${userId}/${timestamp}-${rand}.${ext}` and resized thumbnails cache beside
 * them at `${key}.w${width}.jpg`.
 */
export const r2PhotoStorageLayer: {
  (images: Cloudflare.Images.ImagesClient): (bucket: Cloudflare.R2.ReadWriteBucketClient) => ReturnType<typeof storageLayer>;
  (bucket: Cloudflare.R2.ReadWriteBucketClient, images: Cloudflare.Images.ImagesClient): ReturnType<typeof storageLayer>;
} = dual(2, storageLayer);
