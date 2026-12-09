import type * as Cloudflare from '@alchemy.run/cloudflare';
import { type BaseRuntimeContext, RuntimeContext } from 'alchemy/RuntimeContext';
import { Clock, Effect, Layer, Stream } from 'effect';
import { SecureRandom } from 'effect/crypto';
import { Hex } from 'effect/encoding';
import { PhotoStorage } from '../../application/photo-storage';
import { PhotoMissing, PhotoStorageError, THUMBNAIL_WIDTHS } from '../../domain/photo';

// RuntimeContext is a phantom guard for Worker bindings; WorkerEnvironment holds the live env.
const runtimeContext = {} as BaseRuntimeContext;

function failed(operation: PhotoStorageError['operation']) {
  return (cause: unknown) => new PhotoStorageError({ operation, cause });
}

/**
 * Cloudflare R2 + Images implementation of PhotoStorage. Originals live under
 * `${userId}/${timestamp}-${rand}.${ext}` and resized thumbnails cache beside
 * them at `${key}.w${width}.jpg`.
 */
export function r2PhotoStorageLayer(
  bucket: Cloudflare.R2.ReadWriteBucketClient,
  images: Cloudflare.Images.ImagesClient,
) {
  return Layer.effect(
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
          .pipe(Effect.provideService(RuntimeContext, runtimeContext), Effect.mapError(failed('save')));
        return key;
      });

      const read = Effect.fn('PhotoStorage.read')(function* (key: string) {
        const object = yield* bucket
          .get(key)
          .pipe(Effect.provideService(RuntimeContext, runtimeContext), Effect.mapError(failed('read')));
        if (object === null) {
          return yield* new PhotoStorageError({ operation: 'read', cause: new PhotoMissing() });
        }
        return yield* object.bytes().pipe(Effect.mapError(failed('read')));
      });

      const remove = Effect.fn('PhotoStorage.remove')(function* (key: string) {
        const keys = [key, ...THUMBNAIL_WIDTHS.map((width) => `${key}.w${width}.jpg`)];
        yield* bucket
          .delete(keys)
          .pipe(Effect.provideService(RuntimeContext, runtimeContext), Effect.mapError(failed('remove')));
      });

      const removeAll = Effect.fn('PhotoStorage.removeAll')(
        function* (userId: string) {
          const prefix = `${userId}/`;
          let cursor: string | undefined;
          while (true) {
            const listed = yield* bucket
              .list(cursor === undefined ? { prefix } : { prefix, cursor })
              .pipe(Effect.provideService(RuntimeContext, runtimeContext));
            const keys = listed.objects.map((object) => object.key);
            if (keys.length > 0) {
              yield* bucket.delete(keys).pipe(Effect.provideService(RuntimeContext, runtimeContext));
            }
            if (!listed.truncated) break;
            cursor = listed.cursor;
          }
        },
        Effect.mapError(failed('remove')),
      );

      const open = Effect.fn('PhotoStorage.open')(function* (key: string, width?: string) {
        if (width === undefined) {
          const object = yield* bucket.get(key).pipe(
            Effect.provideService(RuntimeContext, runtimeContext),
            Effect.mapError(() => new PhotoMissing()),
          );
          if (object === null) return yield* new PhotoMissing();
          return { _tag: 'Stream' as const, stream: object.body, contentLength: object.size };
        }

        const thumbKey = `${key}.w${width}.jpg`;
        const cached = yield* bucket.get(thumbKey).pipe(
          Effect.provideService(RuntimeContext, runtimeContext),
          Effect.mapError(() => new PhotoMissing()),
        );
        if (cached !== null) {
          return { _tag: 'Stream' as const, stream: cached.body, contentLength: cached.size };
        }

        const original = yield* bucket.get(key).pipe(
          Effect.provideService(RuntimeContext, runtimeContext),
          Effect.mapError(() => new PhotoMissing()),
        );
        if (original === null) return yield* new PhotoMissing();

        const bytes = yield* original.bytes().pipe(Effect.mapError(() => new PhotoMissing()));
        const transformed = yield* images.input(Stream.make(bytes)).pipe(
          Effect.map((transformer) =>
            transformer.transform({ width: Number(width), fit: 'scale-down' }),
          ),
          Effect.flatMap((transformer) => transformer.output({ format: 'image/jpeg', quality: 80 })),
          Effect.flatMap((result) => result.response),
          Effect.flatMap((response) =>
            Effect.tryPromise({
              try: async () => new Uint8Array(await response.arrayBuffer()),
              catch: () => new PhotoMissing(),
            }),
          ),
          Effect.provideService(RuntimeContext, runtimeContext),
          Effect.mapError(() => new PhotoMissing()),
        );

        // Cache thumbnail for subsequent reads; a cache write failure should not block delivery.
        yield* bucket
          .put(thumbKey, transformed, { httpMetadata: { contentType: 'image/jpeg' } })
          .pipe(Effect.provideService(RuntimeContext, runtimeContext), Effect.ignore);

        return { _tag: 'Bytes' as const, bytes: transformed };
      });

      const locate = () => Effect.fail(new PhotoMissing());

      return PhotoStorage.of({ save, read, remove, removeAll, locate, open });
    }),
  ).pipe(Layer.provide(SecureRandom.layerWebCrypto));
}
