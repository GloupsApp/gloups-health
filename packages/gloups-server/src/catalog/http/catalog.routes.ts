import { Effect } from 'effect';
import { BadRequestException, NotFoundException } from '../../http/errors';
import { streamFile } from '../../http/files';
import { z } from 'zod';
import { mealTypeSchema } from '@gloups/contracts';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { Catalog } from '../application/catalog';
import type { ProductNotFound } from '../domain/errors';
import { isValidBarcode } from '../domain/product';
import type { CatalogImagesService } from '../infrastructure/images.service';
import type { OfflineCatalogService } from '../infrastructure/offline.service';

const logSchema = z.object({
  requestId: z.string().min(8).max(64).optional(),
  barcode: z.string(),
  grams: z.number().positive().max(5000),
  eatenAt: z.coerce.date().optional(),
  mealType: mealTypeSchema.optional(),
});

/** The one place a catalogue failure takes on an HTTP shape. */
function productNotFound<A, R>(effect: Effect.Effect<A, ProductNotFound, R>) {
  return Effect.mapError(effect, () => new NotFoundException('product_not_found'));
}

export function registerCatalogRoutes(
  routes: RouteRegistrar,
  catalog: Catalog['Service'],
  offline: OfflineCatalogService,
  images: CatalogImagesService,
): void {
  routes.authenticated('GET', '/catalog/offline/manifest', () => {
    return offline.manifest();
  });

  /**
   * Streamed rather than loaded: the file is tens of megabytes and several
   * phones may pull it at once.
   */
  routes.authenticated(
    'GET',
    '/catalog/offline/catalog.sqlite',
    Effect.fn('/catalog/offline/catalog.sqlite')(function* () {
      const manifest = yield* offline.manifest();
      // Stored gzipped and declared as such, so the phone's HTTP stack inflates
      // it and no gzip implementation has to ship in the app.
      return streamFile(yield* offline.catalogPath(), {
        'content-type': 'application/vnd.sqlite3',
        'content-encoding': 'gzip',
        'content-length': String(manifest.bytes),
        'cache-control': 'private, max-age=3600',
      });
    }),
  );

  /** The changes since the build before, gzipped JSON, for a phone that holds it. */
  routes.authenticated(
    'GET',
    '/catalog/offline/delta.json',
    Effect.fn('/catalog/offline/delta.json')(function* () {
      const manifest = yield* offline.manifest();
      if (manifest.delta === null) return yield* Effect.fail(new NotFoundException('delta_not_built'));
      return streamFile(yield* offline.deltaPath(), {
        'content-type': 'application/json',
        'content-encoding': 'gzip',
        'content-length': String(manifest.delta.bytes),
        'cache-control': 'private, max-age=3600',
      });
    }),
  );

  /** Products by name, out of the French export kept in our own database. */
  routes.authenticated(
    'GET',
    '/catalog/search',
    Effect.fn('/catalog/search')(function* ({ query: searchParam }) {
      const query = searchParam('q');
      const trimmed = (query ?? '').trim();
      if (trimmed.length < 2) return yield* Effect.fail(new BadRequestException('query_too_short'));

      const products = yield* catalog.search(trimmed);
      // Their pictures are pulled while the person reads the names.
      yield* images.warm(products.filter((one) => one.imageUrl !== null).map((one) => one.barcode));
      return { products };
    }),
  );

  /**
   * A packaging shot, held here after the first person asks for it: it is
   * public photography, so it travels without a token and is cached hard.
   */
  routes.public(
    'GET',
    '/catalog/image/:code',
    Effect.fn('/catalog/image/:code')(function* ({ param, query: searchParam }) {
      const code = param('code');
      const size = searchParam('size');
      if (!isValidBarcode(code)) return yield* Effect.fail(new BadRequestException('invalid_barcode'));

      return streamFile(yield* images.storedPath(code, size === 'full'), {
        'content-type': 'image/jpeg',
        'cache-control': 'public, max-age=2592000, immutable',
      });
    }),
  );

  routes.authenticated('GET', '/catalog/barcode/:code', ({ param }) => {
    const code = param('code');
    if (!isValidBarcode(code)) return Effect.fail(new BadRequestException('invalid_barcode'));
    return catalog.lookup(code).pipe(productNotFound);
  });

  routes.authenticated('GET', '/catalog/barcode/:code/alternatives', ({ param }) => {
    const code = param('code');
    if (!isValidBarcode(code)) return Effect.fail(new BadRequestException('invalid_barcode'));
    return catalog.alternatives(code).pipe(productNotFound);
  });

  routes.authenticated(
    'POST',
    '/catalog/log',
    ({ userId, body }) => {
      const parsed = logSchema.safeParse(body);
      if (!parsed.success || !isValidBarcode(parsed.data.barcode)) {
        return Effect.fail(new BadRequestException('invalid_body'));
      }

      return catalog
        .logProduct({
          userId: UserId.make(userId),
          requestId: parsed.data.requestId,
          barcode: parsed.data.barcode,
          grams: parsed.data.grams,
          eatenAt: parsed.data.eatenAt ?? new Date(),
          mealType: parsed.data.mealType,
        })
        .pipe(productNotFound);
    },
    { body: true },
  );
}
