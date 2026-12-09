import { Clock, Effect, FileSystem, Layer, Path } from 'effect';
import { SecureRandom } from 'effect/crypto';
import { Hex } from 'effect/encoding';
import sharp from 'sharp';
import { PhotoStorage } from '../../application/photo-storage';
import { PhotoMissing, PhotoStorageError, THUMBNAIL_WIDTHS } from '../../domain/photo';

function failed(operation: PhotoStorageError['operation']) {
  return (cause: unknown) => new PhotoStorageError({ operation, cause });
}

/**
 * Locally a key is a file on disk; in production the same key addresses an S3
 * object, and only this adapter changes.
 */
export function photoStorageLayer(directory: string) {
  return Layer.effect(
    PhotoStorage,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const random = yield* SecureRandom.SecureRandom;

      const pathFor = (key: string) => path.resolve(directory, key);
      const randomHex = (bytes: number) => Effect.map(random.randomBytes(bytes), Hex.encode);
      const discard = (target: string) => fs.remove(target, { force: true }).pipe(Effect.ignore);

      const save = Effect.fn('PhotoStorage.save')(function* (
        userId: string,
        image: Uint8Array,
        extension: string = 'jpg',
      ) {
        const name = `${yield* Clock.currentTimeMillis}-${yield* randomHex(6)}.${extension}`;
        const key = path.join(userId, name);
        const target = pathFor(key);
        yield* fs.makeDirectory(path.dirname(target), { recursive: true }).pipe(Effect.mapError(failed('save')));
        yield* fs.writeFile(target, image).pipe(
          Effect.mapError(failed('save')),
          Effect.tapError(() => discard(target)),
          Effect.uninterruptible,
        );
        return key;
      });

      const read = (key: string) => fs.readFile(pathFor(key)).pipe(Effect.mapError(failed('read')));

      const remove = (key: string) =>
        Effect.suspend(() => {
          const target = pathFor(key);
          return Effect.forEach(
            [target, ...THUMBNAIL_WIDTHS.map((width) => `${target}.w${width}.jpg`)],
            (one) => fs.remove(one, { force: true }).pipe(Effect.mapError(failed('remove'))),
            { concurrency: 'unbounded', discard: true },
          );
        });

      const removeAll = (userId: string) =>
        fs.remove(path.resolve(directory, userId), { recursive: true, force: true }).pipe(
          Effect.mapError(failed('remove')),
        );

      const locate = Effect.fn('PhotoStorage.locate')(function* (key: string, width?: string) {
        const original = pathFor(key);
        const target = width === undefined ? original : `${original}.w${width}.jpg`;
        if (yield* fs.exists(target).pipe(Effect.orElseSucceed(() => false))) return target;
        if (target === original) return yield* new PhotoMissing();

        // Written aside and moved, so a reader never opens a half-written copy.
        const part = `${target}.${yield* randomHex(4)}.part`;
        yield* Effect.tryPromise({
          try: () =>
            sharp(original)
              .rotate()
              .resize({ width: Number(width), withoutEnlargement: true })
              .jpeg({ quality: 80, mozjpeg: true })
              .toFile(part),
          catch: () => new PhotoMissing(),
        }).pipe(
          Effect.andThen(fs.rename(part, target).pipe(Effect.mapError(() => new PhotoMissing()))),
          Effect.tapError(() => discard(part)),
        );
        return target;
      });

      const open = (key: string, width?: string) =>
        locate(key, width).pipe(Effect.map((filePath) => ({ _tag: 'File' as const, path: filePath })));

      return PhotoStorage.of({ save, read, remove, removeAll, locate, open });
    }),
  ).pipe(Layer.provide(SecureRandom.layerWebCrypto));
}
