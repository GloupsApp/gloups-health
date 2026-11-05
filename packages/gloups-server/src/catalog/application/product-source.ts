import { Context, type Effect } from 'effect';
import type { AdditiveFacts, Alternative, CatalogProduct } from '../domain/product';

/** The outside catalogue products come from. */
export class ProductSource extends Context.Service<
  ProductSource,
  {
    /** Answers null when the source has nothing, which a throttled request also looks like. */
    fetchProduct(barcode: string): Effect.Effect<CatalogProduct | null>;
    fetchAlternatives(categories: string[], grade: string): Effect.Effect<Alternative[]>;
    fetchAdditives(codes: string[]): Effect.Effect<AdditiveFacts[]>;
  }
>()('gloups/catalog/ProductSource') {}
