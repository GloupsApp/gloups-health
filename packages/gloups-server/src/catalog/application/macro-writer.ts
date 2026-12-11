import { Context, type Effect } from 'effect';
import type { Macros } from '../domain/macros';
import type { CatalogProduct } from '../domain/product';

/** Reads a product for what it is, to fill the lines its label left out. */
export class MacroWriter extends Context.Service<
  MacroWriter,
  {
    /** Answers null when no figure can be had: the product stands without them. */
    complete(product: CatalogProduct, missing: readonly string[]): Effect.Effect<Macros | null>;
  }
>()('@gloups/server/catalog/application/macro-writer/MacroWriter') {}
