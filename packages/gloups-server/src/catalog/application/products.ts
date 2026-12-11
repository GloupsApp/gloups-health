import { Context, type Effect } from 'effect';
import type { Macros } from '../domain/macros';
import type { AdditiveFacts, CachedProduct, CatalogEntry, CatalogProduct } from '../domain/product';

/** Where products, the French export, and additive verdicts are kept. */
export class Products extends Context.Service<
  Products,
  {
    findCached(barcode: string): Effect.Effect<CachedProduct | undefined>;
    save(product: CatalogProduct, macrosFilled: boolean, now: Date): Effect.Effect<void>;
    saveMacros(barcode: string, macros: Macros): Effect.Effect<void>;
    findEntry(barcode: string): Effect.Effect<CatalogEntry | undefined>;
    searchEntries(query: string): Effect.Effect<CatalogEntry[]>;
    knownAdditives(codes: readonly string[]): Effect.Effect<AdditiveFacts[]>;
    saveAdditives(facts: readonly AdditiveFacts[]): Effect.Effect<void>;
  }
>()('@gloups/server/catalog/application/products') {}
