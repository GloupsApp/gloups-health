import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Effect, Layer } from 'effect';
import sharp from 'sharp';
import { PhotoStorage } from '../../application/photo-storage';
import { PhotoMissing, PhotoStorageError, THUMBNAIL_WIDTHS } from '../../domain/photo';

/**
 * Locally a key is a file on disk; in production the same key addresses an S3
 * object, and only this adapter changes.
 */
export function diskPhotoStorage(directory: string): PhotoStorage['Service'] {
  const pathFor = (key: string) => resolve(directory, key);

  const exists = (path: string) =>
    Effect.tryPromise(() => stat(path)).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );

  const save = Effect.fn('PhotoStorage.save')(function* (
    userId: string,
    image: Buffer,
    extension: string = 'jpg',
  ) {
    const key = join(userId, `${Date.now()}-${randomBytes(6).toString('hex')}.${extension}`);
    const target = pathFor(key);
    yield* Effect.tryPromise({
      try: () => mkdir(dirname(target), { recursive: true }),
      catch: (cause) => new PhotoStorageError({ operation: 'save', cause }),
    });
    yield* Effect.tryPromise({
      try: () => writeFile(target, image),
      catch: (cause) => new PhotoStorageError({ operation: 'save', cause }),
    }).pipe(
      Effect.tapError(() => Effect.tryPromise(() => rm(target, { force: true })).pipe(Effect.ignore)),
      Effect.uninterruptible,
    );
    return key;
  });

  const read = (key: string) =>
    Effect.tryPromise({
      try: (signal) => readFile(pathFor(key), { signal }),
      catch: (cause) => new PhotoStorageError({ operation: 'read', cause }),
    });

  const remove = (key: string) =>
    Effect.suspend(() => {
      const path = pathFor(key);
      return Effect.forEach(
        [path, ...THUMBNAIL_WIDTHS.map((width) => `${path}.w${width}.jpg`)],
        (one) =>
          Effect.tryPromise({
            try: () => rm(one, { force: true }),
            catch: (cause) => new PhotoStorageError({ operation: 'remove', cause }),
          }),
        { concurrency: 'unbounded', discard: true },
      );
    });

  const removeAll = (userId: string) =>
    Effect.tryPromise({
      try: () => rm(resolve(directory, userId), { recursive: true, force: true }),
      catch: (cause) => new PhotoStorageError({ operation: 'remove', cause }),
    });

  const locate = Effect.fn('PhotoStorage.locate')(function* (key: string, width?: string) {
    const original = pathFor(key);
    const path = width === undefined ? original : `${original}.w${width}.jpg`;
    if (yield* exists(path)) return path;
    if (path === original) return yield* new PhotoMissing();

    // Written aside and moved, so a reader never opens a half-written copy.
    const part = `${path}.${randomBytes(4).toString('hex')}.part`;
    yield* Effect.tryPromise({
      try: async () => {
        await sharp(original)
          .rotate()
          .resize({ width: Number(width), withoutEnlargement: true })
          .jpeg({ quality: 80, mozjpeg: true })
          .toFile(part);
        await rename(part, path);
      },
      catch: () => new PhotoMissing(),
    }).pipe(Effect.tapError(() => Effect.tryPromise(() => rm(part, { force: true })).pipe(Effect.ignore)));
    return path;
  });

  return { save, read, remove, removeAll, locate };
}

export function photoStorageLayer(directory: string) {
  return Layer.succeed(PhotoStorage, diskPhotoStorage(directory));
}
