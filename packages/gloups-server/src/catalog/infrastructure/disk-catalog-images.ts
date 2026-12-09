import { Data, Deferred, Effect, FileSystem, Layer, Path, Scope } from 'effect';
import type { EffectDrizzleQueryError } from 'drizzle-orm/effect-core';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';
import { CatalogImages } from '../application/catalog-images';
import { ImageNotFound } from '../domain/errors';
import type { CatalogConfig } from '../../config';
import { Database } from '../../db/database';

const FETCH_TIMEOUT = '20 seconds';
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

  const fromProduct = Effect.fn('CatalogImages.fromProduct')(function* (barcode: string) {
    const product = yield* db.query.product.findFirst({
      where: { barcode },
      columns: { imageUrl: true },
    });
    return product?.imageUrl ?? null;
  });

  const download = Effect.fn('CatalogImages.download')(function* (barcode: string, full: boolean) {
    const file = imagePath(barcode, full);
    if (yield* fs.exists(file).pipe(Effect.orElseSucceed(() => false))) return file;

    const entry = yield* db.query.catalogEntry.findFirst({
      where: { barcode },
      columns: { imageUrl: true },
    });
    const thumbnail = entry?.imageUrl ?? (yield* fromProduct(barcode));
    if (!thumbnail) return null;

    // Open Food Facts names every cut of a shot alike and ends it with its size.
    const source = full ? thumbnail.replace(/\.(100|200|400)\.jpg$/, '.full.jpg') : thumbnail;
    const onFailure = (cause: unknown) => new ImageDownloadError({ cause });
    return yield* Effect.gen(function* () {
      const body = yield* client.get(source.replace(SLOW_HOST, FAST_HOST)).pipe(
        Effect.flatMap(
          HttpClientResponse.matchStatus({
            '2xx': (response) => Effect.map(response.arrayBuffer, (bytes) => new Uint8Array(bytes)),
            orElse: () => Effect.succeed(null),
          }),
        ),
        Effect.timeout(FETCH_TIMEOUT),
        Effect.mapError(onFailure),
      );
      if (body === null || body.byteLength === 0) return null;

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

    return yield* fs.readFile(stored).pipe(Effect.orElseSucceed(() => null));
  });

  const warm = (barcodes: string[]) =>
    Effect.forEach(barcodes, (code) => fetchOnce(code).pipe(Effect.catch(() => noImage(code))), {
      concurrency: WARM_AT_ONCE,
      discard: true,
    }).pipe(Effect.forkIn(scope), Effect.asVoid);

  const open = (barcode: string, full: boolean = false) =>
    storedPath(barcode, full).pipe(Effect.map((filePath) => ({ _tag: 'File' as const, path: filePath })));

  return { storedPath, open, bytes, warm };
}

/** Downloads outlive the request that asked, so they belong to the server's scope. */
export function catalogImagesLayer(config: CatalogConfig) {
  return Layer.effect(
    CatalogImages,
    Effect.gen(function* () {
      return diskCatalogImages(
        yield* Database,
        config,
        yield* Scope.Scope,
        yield* FileSystem.FileSystem,
        yield* Path.Path,
        HttpClient.mapRequest(
          yield* HttpClient.HttpClient,
          HttpClientRequest.setHeader('user-agent', config.imageUserAgent),
        ),
      );
    }),
  );
}
