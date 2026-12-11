import { Effect, Layer } from 'effect';
import { HttpClient, HttpClientRequest } from 'effect/http';
import type { CatalogConfig } from '../../config';
import { ProductSource } from '../application/product-source';
import { CatalogUnavailable } from '../domain/errors';
import { fetchAdditives } from './additives';
import { fetchAlternatives, fetchProduct } from './openfoodfacts';

/** Why it failed is already counted where the call is made; past here it is one thing. */
const unavailable = Effect.mapError(() => CatalogUnavailable.make());

export function productSourceLayer(config: CatalogConfig) {
  return HttpClient.HttpClient.pipe(
    Effect.map((http) => {
      const client = HttpClient.mapRequest(http, HttpClientRequest.setHeader('user-agent', config.lookupUserAgent));
      return ProductSource.of({
        fetchProduct: (barcode) => fetchProduct(barcode, client).pipe(unavailable),
        fetchAlternatives: (categories, grade) => fetchAlternatives(categories, grade, client).pipe(unavailable),
        fetchAdditives: (codes) => fetchAdditives(codes, client).pipe(unavailable),
      });
    }),
    Layer.effect(ProductSource),
  );
}
