import { BadRequestException, NotFoundException } from '../http/errors';
import { streamFile } from '../http/files';
import { z } from 'zod';
import { mealTypeSchema } from '@mioum/contracts';
import type { CatalogService } from './catalog.service';
import type { CatalogImagesService } from './images.service';
import type { OfflineCatalogService } from './offline.service';
import { isValidBarcode } from './openfoodfacts';
import type { RouteRegistrar } from '../http/router';

const logSchema = z.object({
  requestId: z.string().min(8).max(64).optional(),
  barcode: z.string(),
  grams: z.number().positive().max(5000),
  eatenAt: z.coerce.date().optional(),
  mealType: mealTypeSchema.optional(),
});

export function registerCatalogRoutes(
  routes: RouteRegistrar,
  catalog: CatalogService,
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
  routes.authenticated('GET', '/catalog/offline/catalog.sqlite', async () => {
    const manifest = await offline.manifest();
    // Stored gzipped and declared as such, so the phone's HTTP stack inflates
    // it and no gzip implementation has to ship in the app.
    return streamFile(await offline.stream(), {
      'content-type': 'application/vnd.sqlite3',
      'content-encoding': 'gzip',
      'content-length': String(manifest.bytes),
      'cache-control': 'private, max-age=3600',
    });
  });

  /** The changes since the build before, gzipped JSON, for a phone that holds it. */
  routes.authenticated('GET', '/catalog/offline/delta.json', async () => {
    const manifest = await offline.manifest();
    if (manifest.delta === null) throw new NotFoundException('delta_not_built');
    return streamFile(await offline.streamDelta(), {
      'content-type': 'application/json',
      'content-encoding': 'gzip',
      'content-length': String(manifest.delta.bytes),
      'cache-control': 'private, max-age=3600',
    });
  });

  /** Products by name, out of the French export kept in our own database. */
  routes.authenticated('GET', '/catalog/search', async ({ query: searchParam }) => {
    const query = searchParam('q');
    const trimmed = (query ?? '').trim();
    if (trimmed.length < 2) throw new BadRequestException('query_too_short');

    const products = await catalog.search(trimmed);
    // Their pictures are pulled while the person reads the names.
    images.warm(products.filter((one) => one.imageUrl !== null).map((one) => one.barcode));
    return { products };
  });

  /**
   * A packaging shot, held here after the first person asks for it: it is
   * public photography, so it travels without a token and is cached hard.
   */
  routes.public('GET', '/catalog/image/:code', async ({ param, query: searchParam }) => {
    const code = param('code');
    const size = searchParam('size');
    if (!isValidBarcode(code)) throw new BadRequestException('invalid_barcode');

    return streamFile(await images.stream(code, size === 'full'), {
      'content-type': 'image/jpeg',
      'cache-control': 'public, max-age=2592000, immutable',
    });
  });

  routes.authenticated('GET', '/catalog/barcode/:code', ({ param }) => {
    const code = param('code');
    if (!isValidBarcode(code)) throw new BadRequestException('invalid_barcode');
    return catalog.lookup(code);
  });

  routes.authenticated('GET', '/catalog/barcode/:code/alternatives', ({ param }) => {
    const code = param('code');
    if (!isValidBarcode(code)) throw new BadRequestException('invalid_barcode');
    return catalog.alternatives(code);
  });

  routes.authenticated(
    'POST',
    '/catalog/log',
    ({ userId, body }) => {
      const parsed = logSchema.safeParse(body);
      if (!parsed.success || !isValidBarcode(parsed.data.barcode)) {
        throw new BadRequestException('invalid_body');
      }

      return catalog.logProduct({
        userId,
        requestId: parsed.data.requestId,
        barcode: parsed.data.barcode,
        grams: parsed.data.grams,
        eatenAt: parsed.data.eatenAt ?? new Date(),
        mealType: parsed.data.mealType,
      });
    },
    { body: true },
  );
}
