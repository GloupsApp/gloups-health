import { Array as Arr, DateTime, Effect, String as Str } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { sendBinary } from '../../http/binary';
import { BadRequest, NotFound, Unavailable } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { RequestLanguage } from '../../shared/domain/language';
import { Catalog } from '../application/catalog';
import type { CatalogUnavailable, OfflineFileMissing, ProductNotFound } from '../domain/errors';
import { isValidBarcode } from '../domain/product';
import { CatalogImages } from '../application/catalog-images';
import { OfflineCatalog } from '../application/offline-catalog';
import { type OfflineCountry, readOfflineCountry } from '../domain/offline-country';

/**
 * The one place a catalogue failure takes on an HTTP shape. An outage is a 503,
 * never a 404: the phone keeps a meal it could not log, but forgets an unknown barcode.
 */
function catalogFailure<A, R>(effect: Effect.Effect<A, ProductNotFound | CatalogUnavailable, R>) {
  return Effect.mapError(effect, (failure) =>
    failure._tag === 'CatalogUnavailable'
      ? Unavailable.make({ code: 'catalog_unavailable' })
      : NotFound.make({ message: 'product_not_found' }),
  );
}

function missingFile({ file }: OfflineFileMissing) {
  return Effect.fail(NotFound.make({ message: `${file}_not_built` }));
}

/** An unknown country is refused rather than served France: the phone asked for something else. */
function offlineCountry(query: { readonly country?: string }): Effect.Effect<OfflineCountry, BadRequest> {
  const country = readOfflineCountry(query.country);
  return country === null ? Effect.fail(BadRequest.make({ message: 'unknown_country' })) : Effect.succeed(country);
}

function readBarcode(code: string): Effect.Effect<string, BadRequest> {
  return isValidBarcode(code)
    ? Effect.succeed(code)
    : Effect.fail(BadRequest.make({ message: 'invalid_barcode' }));
}

export const catalogRoutes = HttpApiBuilder.group(
  GloupsApi,
  'catalog',
  Effect.fnUntraced(function* (handlers) {
    const catalog = yield* Catalog;
    const offline = yield* OfflineCatalog;
    const images = yield* CatalogImages;

    return (
      handlers
        .handle('manifest', ({ query }) =>
          offlineCountry(query).pipe(Effect.flatMap((country) => offline.manifest(country).pipe(Effect.catch(missingFile)))),
        )
        /**
         * Streamed rather than loaded: the file is tens of megabytes and several
         * phones may pull it at once.
         */
        .handle(
          'offlineFile',
          Effect.fn('/catalog/offline/catalog.sqlite')(function* ({ query }) {
            const country = yield* offlineCountry(query);
            // The manifest is written last, so without one the build never finished.
            yield* offline.manifest(country).pipe(Effect.catch(missingFile));
            const source = yield* offline.openCatalog(country).pipe(Effect.catch(missingFile));
            // Stored gzipped and declared as such, so the phone's HTTP stack inflates
            // it and no gzip implementation has to ship in the app.
            return yield* sendBinary(
              source,
              {
                'content-type': 'application/vnd.sqlite3',
                'content-encoding': 'gzip',
                'cache-control': 'private, max-age=3600',
                // Bun would otherwise name the file on disk here.
                'content-disposition': 'inline',
              },
              'catalog_not_built',
            );
          }),
        )
        /** The changes since the build before, gzipped JSON, for a phone that holds it. */
        .handle(
          'delta',
          Effect.fn('/catalog/offline/delta.json')(function* ({ query }) {
            const country = yield* offlineCountry(query);
            const manifest = yield* offline.manifest(country).pipe(Effect.catch(missingFile));
            if (manifest.delta === null) return yield* NotFound.make({ message: 'delta_not_built' });
            const source = yield* offline.openDelta(country).pipe(Effect.catch(missingFile));
            return yield* sendBinary(
              source,
              {
                'content-type': 'application/json',
                'content-encoding': 'gzip',
                'cache-control': 'private, max-age=3600',
              },
              'delta_not_built',
            );
          }),
        )
        /** Products by name, out of the French export kept in our own database. */
        .handle('search', ({ query }) =>
          Effect.gen(function* () {
            const trimmed = Str.trim(query.q ?? '');
            if (trimmed.length < 2) return yield* BadRequest.make({ message: 'query_too_short' });

            const language = yield* RequestLanguage;
            const products = yield* catalog.search(trimmed, language);
            // Their pictures are pulled while the person reads the names.
            yield* images.warm(
              Arr.map(
                Arr.filter(products, (one) => one.imageUrl !== null),
                (one) => one.barcode,
              ),
            );
            return { products };
          }),
        )
        /**
         * A packaging shot, held here after the first person asks for it: it is
         * public photography, so it travels without a token and is cached hard.
         */
        .handle('image', ({ params, query }) =>
          Effect.gen(function* () {
            const code = yield* readBarcode(params.code);
            const source = yield* images
              .open(code, query.size === 'full')
              .pipe(Effect.mapError(() => NotFound.make({ message: 'image_not_found' })));
            return yield* sendBinary(
              source,
              {
                'content-type': 'image/jpeg',
                'cache-control': 'public, max-age=2592000, immutable',
              },
              'image_not_found',
            );
          }),
        )
        .handle('barcode', ({ params }) =>
          RequestLanguage.use((language) =>
            readBarcode(params.code).pipe(
              Effect.flatMap((code) => catalog.lookup(code, language).pipe(catalogFailure)),
            ),
          ),
        )
        .handle('alternatives', ({ params }) =>
          RequestLanguage.use((language) =>
            readBarcode(params.code).pipe(
              Effect.flatMap((code) => catalog.alternatives(code, language).pipe(catalogFailure)),
            ),
          ),
        )
        .handle('log', ({ payload }) =>
          Effect.gen(function* () {
            if (!isValidBarcode(payload.barcode)) return yield* BadRequest.make({ message: 'invalid_body' });
            return yield* catalog
              .logProduct({
                userId: yield* CurrentUser,
                requestId: payload.requestId,
                barcode: payload.barcode,
                grams: payload.grams,
                eatenAt: payload.eatenAt ?? (yield* DateTime.nowAsDate),
                mealType: payload.mealType,
                language: yield* RequestLanguage,
              })
              .pipe(catalogFailure);
          }),
        )
    );
  }),
);
