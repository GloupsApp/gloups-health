import { Context, type Effect } from 'effect';
import type { CatalogUnavailable } from '../domain/errors';
import type { AdditiveFacts, Alternative, CatalogProduct } from '../domain/product';

/** The outside catalogue products come from. */
export class ProductSource extends Context.Service<
  ProductSource,
  {
    /** Answers null when the source has no such product, and fails when it could not say. */
    fetchProduct(barcode: string): Effect.Effect<CatalogProduct | null, CatalogUnavailable>;
    fetchAlternatives(categories: string[], grade: string): Effect.Effect<Alternative[], CatalogUnavailable>;
    fetchAdditives(codes: string[]): Effect.Effect<AdditiveFacts[], CatalogUnavailable>;
  }
>()('@gloups/server/catalog/application/product-source/ProductSource') {}
