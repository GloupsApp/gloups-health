import { Deferred, Effect, FileSystem, Layer, Path, Scope } from 'effect';
import type { EffectDrizzleQueryError } from 'drizzle-orm/effect-core';
import { HttpClient } from 'effect/http';
import type { CatalogConfig } from '../../config';
import { Database } from '../../db/database';
import { CatalogImages } from '../application/catalog-images';
import { ImageNotFound } from '../domain/errors';
import { catalogImageClient, downloadCatalogImage, ImageDownloadError, noImage } from './catalog-image-download';

/** Enough to fill a screen of results while the names are still being read. */
const WARM_AT_ONCE = 8;

function diskCatalogImages(
  db: Database['Service'],
  config: CatalogConfig,
  scope: Scope.Scope,
  fs: FileSystem.FileSystem,
  path: Path.Path,
  client: HttpClient.HttpClient,
): CatalogImages['Service'] {
  const pending = new Map<string, Deferred.Deferred<string | null, EffectDrizzleQueryError>>();

  const imagePath = (barcode: string, full: boolean) =>
    path.resolve(config.directory, 'images', full ? `${barcode}.full.jpg` : `${barcode}.jpg`);

  const download = Effect.fn('CatalogImages.download')(function* (barcode: string, full: boolean) {
    const file = imagePath(barcode, full);
    if (yield* fs.exists(file).pipe(Effect.orElseSucceed(() => false))) return file;

    const body = yield* downloadCatalogImage(db, client, barcode, full);
    if (body === null) return null;

    const onFailure = (cause: unknown) => new ImageDownloadError({ cause });
    return yield* Effect.gen(function* () {
      yield* fs.makeDirectory(path.dirname(file), { recursive: true }).pipe(Effect.mapError(onFailure));
      // Written aside and moved, so a reader never opens a half-written file.
      const part = `${file}.part`;
      yield* fs.writeFile(part, body).pipe(
        Effect.andThen(fs.rename(part, file)),
        Effect.mapError(onFailure),
        Effect.tapError(() => fs.remove(part, { force: true }).pipe(Effect.ignore)),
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

  const open = Effect.fn('CatalogImages.open')(function* (barcode: string, full: boolean = false) {
    const stored = yield* fetchOnce(barcode, full).pipe(Effect.orDie);
    if (stored === null) return yield* new ImageNotFound();
    return { _tag: 'File' as const, path: stored };
  });

  const bytes = (barcode: string) =>
    fetchOnce(barcode).pipe(
      Effect.flatMap((file) => (file === null ? Effect.succeed(null) : fs.readFile(file))),
      Effect.orElseSucceed(() => null),
    );

  const warm = (barcodes: string[]) =>
    Effect.forEach(
      barcodes,
      (code) => fetchOnce(code).pipe(Effect.catch(() => noImage(code))),
      { concurrency: WARM_AT_ONCE, discard: true },
    ).pipe(Effect.forkIn(scope), Effect.asVoid);

  return { open, bytes, warm };
}

/**
 * Packaging shots are fetched once from Open Food Facts, saved on disk and
 * served from there. `warm` runs in the layer's scope so every download stops
 * with the server.
 */
export function catalogImagesLayer(config: CatalogConfig) {
  return Layer.effect(
    CatalogImages,
    Effect.gen(function* () {
      const db = yield* Database;
      const scope = yield* Scope.Scope;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const client = catalogImageClient(yield* HttpClient.HttpClient, config);
      return CatalogImages.of(diskCatalogImages(db, config, scope, fs, path, client));
    }),
  );
}
