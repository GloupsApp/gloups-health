import { Effect, Layer } from 'effect';
import type { CatalogConfig } from '../../config';
import { ProductSource } from '../application/product-source';
import { fetchAdditives } from './additives';
import { fetchAlternatives, fetchProduct } from './openfoodfacts';

export function productSourceLayer(config: CatalogConfig) {
  const userAgent = config.lookupUserAgent;
  return Layer.succeed(
    ProductSource,
    ProductSource.of({
      fetchProduct: (barcode) => fetchProduct(barcode, userAgent).pipe(Effect.orDie),
      fetchAlternatives: (categories, grade) =>
        fetchAlternatives(categories, grade, userAgent).pipe(Effect.orDie),
      fetchAdditives: (codes) => fetchAdditives(codes, userAgent).pipe(Effect.orDie),
    }),
  );
}
