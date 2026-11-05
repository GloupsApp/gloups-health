import { Data, Effect } from 'effect';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

/** The widths a list card or a meal header asks for; anything else would fill the disk. */
export const THUMBNAIL_WIDTHS = ['160', '480'];

export class PhotoStorageError extends Data.TaggedError('PhotoStorageError')<{
  readonly operation: 'save' | 'read' | 'remove';
  readonly cause: unknown;
}> {}

/**
 * Photos live behind an opaque key. Locally that is a file on disk; in
 * production the same key addresses an S3 object, and only this class changes.
 */
export class PhotoStorageService {
  constructor(private readonly directory: string) {}

  save = Effect.fn('PhotoStorageService.save')(
    { self: this },
    function* (this: PhotoStorageService, userId: string, image: Buffer, extension: string = 'jpg') {
      const key = join(userId, `${Date.now()}-${randomBytes(6).toString('hex')}.${extension}`);
      const target = this.pathFor(key);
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
    },
  );

  pathFor(key: string): string {
    return resolve(this.directory, key);
  }

  read(key: string) {
    return Effect.tryPromise({
      try: (signal) => readFile(this.pathFor(key), { signal }),
      catch: (cause) => new PhotoStorageError({ operation: 'read', cause }),
    });
  }

  /** Best effort: a file already gone is the outcome wanted. Its smaller copies go with it. */
  remove(key: string) {
    return Effect.suspend(() => {
      const path = this.pathFor(key);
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
  }

  /** Everything this person ever photographed. */
  removeAll(userId: string) {
    return Effect.tryPromise({
      try: () => rm(resolve(this.directory, userId), { recursive: true, force: true }),
      catch: (cause) => new PhotoStorageError({ operation: 'remove', cause }),
    });
  }
}
