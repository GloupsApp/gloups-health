import * as Context from 'effect/Context';
import type * as Effect from 'effect/Effect';
import type * as Option from 'effect/Option';

import type { Macro, Macros } from '../rules/macros.ts';
import type { Product } from '../rules/product.ts';

/** What a product says of itself. Nobody's: the answer goes to the catalogue everyone shares. */
export type ProductLabel = Pick<
  Product,
  'name' | 'brand' | 'kcalPer100' | 'proteinPer100' | 'carbPer100' | 'fatPer100' | 'fiberPer100' | 'ingredients'
>;

/** Reads a product for what it is, to fill the lines its label left out. */
export class MacroWriter extends Context.Service<
  MacroWriter,
  {
    /** All four per 100 g. None after 8 seconds and on any failure: the product stands without them. */
    complete(product: ProductLabel, missing: readonly Macro[]): Effect.Effect<Option.Option<Macros>>;
  }
>()('@gloups/domain/Ai/MacroWriter') {}
