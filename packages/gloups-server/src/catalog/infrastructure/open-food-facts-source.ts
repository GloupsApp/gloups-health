import { Effect, Layer } from 'effect';
import { HttpClient, HttpClientRequest } from 'effect/http';
import type { CatalogConfig } from '../../config';
import { ProductSource } from '../application/product-source';
import { fetchAdditives } from './additives';
import { fetchAlternatives, fetchProduct } from './openfoodfacts';

export function productSourceLayer(config: CatalogConfig) {
  return Layer.effect(
    ProductSource,
    Effect.map(HttpClient.HttpClient, (http) => {
      const client = HttpClient.mapRequest(http, HttpClientRequest.setHeader('user-agent', config.lookupUserAgent));
      return ProductSource.of({
        fetchProduct: (barcode) => fetchProduct(barcode, client).pipe(Effect.orDie),
        fetchAlternatives: (categories, grade) =>
          fetchAlternatives(categories, grade, client).pipe(Effect.orDie),
        fetchAdditives: (codes) => fetchAdditives(codes, client).pipe(Effect.orDie),
      });
    }),
  );
}
