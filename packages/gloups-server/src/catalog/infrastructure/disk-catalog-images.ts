import { Data, Deferred, Effect, Layer, Scope } from 'effect';
import type { EffectDrizzleQueryError } from 'drizzle-orm/effect-core';
import { CatalogImages } from '../application/catalog-images';
import { ImageNotFound } from '../domain/errors';
import type { CatalogConfig } from '../../config';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Database } from '../../db/database';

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

function noImage(barcode: string) {
  return Effect.logWarning(`no image for ${barcode}`).pipe(Effect.annotateLogs('component', 'CatalogImages'));
}

function diskCatalogImages(
  db: Database,
  config: CatalogConfig,
  scope: Scope.Scope,
): CatalogImages['Service'] {
  const pending = new Map<string, Deferred.Deferred<string | null, EffectDrizzleQueryError>>();

  const path = (barcode: string, full: boolean) =>
    resolve(config.directory, 'images', full ? `${barcode}.full.jpg` : `${barcode}.jpg`);

  const fromProduct = Effect.fn('CatalogImages.fromProduct')(function* (barcode: string) {
    const product = yield* db.query.product.findFirst({
      where: { barcode },
      columns: { imageUrl: true },
    });
    return product?.imageUrl ?? null;
  });

  const download = Effect.fn('CatalogImages.download')(function* (barcode: string, full: boolean) {
    const file = path(barcode, full);
    const exists = yield* Effect.tryPromise(() => stat(file)).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );
    if (exists) return file;

    const entry = yield* db.query.catalogEntry.findFirst({
      where: { barcode },
      columns: { imageUrl: true },
    });
    const thumbnail = entry?.imageUrl ?? (yield* fromProduct(barcode));
    if (!thumbnail) return null;

    // Open Food Facts names every cut of a shot alike and ends it with its size.
    const source = full ? thumbnail.replace(/\.(100|200|400)\.jpg$/, '.full.jpg') : thumbnail;
    const userAgent = config.imageUserAgent;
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
    }).pipe(Effect.catch(() => noImage(barcode).pipe(Effect.as(null))));
  });

  /** One fetch per barcode at a time, however many readers are waiting. */
  const fetchOnce = Effect.fn('CatalogImages.fetchOnce')(function* (barcode: string, full: boolean = false) {
    const key = full ? `${barcode}:full` : barcode;
    const waiting = yield* Effect.gen(function* () {
      const running = pending.get(key);
      if (running !== undefined) return running;

      const deferred = Deferred.makeUnsafe<string | null, EffectDrizzleQueryError>();
      pending.set(key, deferred);
      yield* download(barcode, full).pipe(
        Effect.onExit((exit) =>
          Effect.gen(function* () {
            pending.delete(key);
            yield* Deferred.done(deferred, exit);
          }),
        ),
        Effect.ignore,
        Effect.forkIn(scope, { uninterruptible: false }),
      );
      return deferred;
    }).pipe(Effect.uninterruptible);
    return yield* Deferred.await(waiting);
  });

  const storedPath = Effect.fn('CatalogImages.storedPath')(function* (
    barcode: string,
    full: boolean = false,
  ) {
    const stored = yield* fetchOnce(barcode, full).pipe(Effect.orDie);
    if (stored === null) return yield* new ImageNotFound();
    return stored;
  });

  const bytes = Effect.fn('CatalogImages.bytes')(function* (barcode: string) {
    const stored = yield* fetchOnce(barcode).pipe(Effect.orDie);
    if (stored === null) return null;

    return yield* Effect.tryPromise((signal) => readFile(stored, { signal })).pipe(
      Effect.orElseSucceed(() => null),
    );
  });

  const warm = (barcodes: string[]) =>
    Effect.forEach(barcodes, (code) => fetchOnce(code).pipe(Effect.catch(() => noImage(code))), {
      concurrency: WARM_AT_ONCE,
      discard: true,
    }).pipe(Effect.forkIn(scope), Effect.asVoid);

  return { storedPath, bytes, warm };
}

/** Downloads outlive the request that asked, so they belong to the server's scope. */
export function catalogImagesLayer(config: CatalogConfig) {
  return Layer.effect(
    CatalogImages,
    Effect.gen(function* () {
      return diskCatalogImages(yield* Database, config, yield* Scope.Scope);
    }),
  );
}
