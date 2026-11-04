import { Data, Deferred, Effect, type Scope } from 'effect';
import type { EffectDrizzleQueryError } from 'drizzle-orm/effect-core';
import { NotFoundException } from '../http/errors';
import { Logger } from '../logger';
import type { CatalogConfig } from '../config';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Database } from '../db/database';

const FETCH_TIMEOUT_MS = 20_000;
/**
 * The export writes images.openfoodfacts.org, which serves a seven kilobyte
 * thumbnail in fourteen seconds. The same path on their CDN answers in a
 * sixth of a second.
 */
const SLOW_HOST = 'https://images.openfoodfacts.org/';
const FAST_HOST = 'https://static.openfoodfacts.org/';
/** Enough to fill a screen of results while the names are still being read. */
const WARM_AT_ONCE = 8;

class ImageDownloadError extends Data.TaggedError('ImageDownloadError')<{
  readonly cause: unknown;
}> {}

export class CatalogImagesService {
  private readonly logger = new Logger(CatalogImagesService.name);
  private readonly pending = new Map<
    string,
    Deferred.Deferred<string | null, EffectDrizzleQueryError>
  >();

  constructor(
    private readonly db: Database,
    private readonly config: CatalogConfig,
    private readonly scope: Scope.Scope,
  ) {}

  private path(barcode: string, full: boolean): string {
    const name = full ? `${barcode}.full.jpg` : `${barcode}.jpg`;
    return resolve(this.config.directory, 'images', name);
  }

  /** The packaging shot, kept here after the first person asks for it. */
  stream = Effect.fn('CatalogImagesService.stream')(
    { self: this },
    function* (this: CatalogImagesService, barcode: string, full: boolean = false) {
      const stored = yield* this.fetchOnce(barcode, full);
      if (stored === null) return yield* Effect.fail(new NotFoundException('image_not_found'));
      return createReadStream(stored);
    },
  );

  /** The same shot as bytes, for a meal that wants to keep it as its own. */
  bytes = Effect.fn('CatalogImagesService.bytes')(
    { self: this },
    function* (this: CatalogImagesService, barcode: string) {
      const stored = yield* this.fetchOnce(barcode);
      if (stored === null) return null;

      return yield* Effect.tryPromise((signal) => readFile(stored, { signal })).pipe(
        Effect.orElseSucceed(() => null),
      );
    },
  );

  /** Pulls what a page of results will ask for, so the asking finds it there. */
  warm(barcodes: string[]) {
    return Effect.forEach(
      barcodes,
      (code) => this.fetchOnce(code).pipe(Effect.catch(() => this.logger.warn(`no image for ${code}`))),
      { concurrency: WARM_AT_ONCE, discard: true },
    ).pipe(Effect.forkIn(this.scope), Effect.asVoid);
  }

  /** One fetch per barcode at a time, however many readers are waiting. */
  private fetchOnce = Effect.fn('CatalogImagesService.fetchOnce')(
    { self: this },
    function* (this: CatalogImagesService, barcode: string, full: boolean = false) {
      const key = full ? `${barcode}:full` : barcode;
      const pending = yield* Effect.gen({ self: this }, function* () {
        const running = this.pending.get(key);
        if (running !== undefined) return running;

        const deferred = Deferred.makeUnsafe<string | null, EffectDrizzleQueryError>();
        this.pending.set(key, deferred);
        yield* this.download(barcode, full).pipe(
          Effect.onExit((exit) =>
            Effect.gen({ self: this }, function* () {
              this.pending.delete(key);
              yield* Deferred.done(deferred, exit);
            }),
          ),
          Effect.ignore,
          Effect.forkIn(this.scope, { uninterruptible: false }),
        );
        return deferred;
      }).pipe(Effect.uninterruptible);
      return yield* Deferred.await(pending);
    },
  );

  private download = Effect.fn('CatalogImagesService.download')(
    { self: this },
    function* (this: CatalogImagesService, barcode: string, full: boolean) {
      const file = this.path(barcode, full);
      const exists = yield* Effect.tryPromise(() => stat(file)).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      );
      if (exists) return file;

      const entry = yield* this.db.query.catalogEntry.findFirst({
        where: { barcode },
        columns: { imageUrl: true },
      });
      const thumbnail = entry?.imageUrl ?? (yield* this.fromProduct(barcode));
      if (!thumbnail) return null;

      // Open Food Facts names every cut of a shot alike and ends it with its size.
      const source = full ? thumbnail.replace(/\.(100|200|400)\.jpg$/, '.full.jpg') : thumbnail;
      const userAgent = this.config.imageUserAgent;
      const onFailure = (cause: unknown) => new ImageDownloadError({ cause });
      return yield* Effect.gen(function* () {
        const body = yield* Effect.tryPromise({
          try: async (signal) => {
            const response = await fetch(source.replace(SLOW_HOST, FAST_HOST), {
              headers: { 'user-agent': userAgent },
              signal: AbortSignal.any([signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]),
            });
            return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
          },
          catch: onFailure,
        });
        if (body === null || body.byteLength === 0) return null;

        yield* Effect.tryPromise({
          try: () => mkdir(resolve(file, '..'), { recursive: true }),
          catch: onFailure,
        });
        // Written aside and moved, so a reader never opens a half-written file.
        const part = `${file}.part`;
        yield* Effect.tryPromise({
          try: () => writeFile(part, body),
          catch: onFailure,
        }).pipe(
          Effect.andThen(Effect.tryPromise({ try: () => rename(part, file), catch: onFailure })),
          Effect.tapError(() => Effect.tryPromise(() => rm(part, { force: true })).pipe(Effect.ignore)),
          Effect.uninterruptible,
        );
        return file;
      }).pipe(Effect.catch(() => this.logger.warn(`no image for ${barcode}`).pipe(Effect.as(null))));
    },
  );

  private fromProduct = Effect.fn('CatalogImagesService.fromProduct')(
    { self: this },
    function* (this: CatalogImagesService, barcode: string) {
      const product = yield* this.db.query.product.findFirst({
        where: { barcode },
        columns: { imageUrl: true },
      });
      return product?.imageUrl ?? null;
    },
  );
}
