import { dual } from 'effect/Function';

import type { Product } from './product.ts';

/** Named as the prompt that asks for them names them. */
export type Macro = 'protéines' | 'glucides' | 'lipides' | 'fibres';

export interface Macros {
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
}

/**
 * A zero beside real calories is a line nobody filled in: no food with a
 * hundred calories per hundred grams is made of nothing at all.
 */
export function missingMacros(product: Product): Macro[] {
  if (product.kcalPer100 <= 0) return [];

  const out: Macro[] = [];
  if (product.proteinPer100 === 0 && product.carbPer100 === 0 && product.fatPer100 === 0) {
    out.push('protéines', 'glucides', 'lipides');
  }
  if (product.fiberPer100 === 0) out.push('fibres');
  return out;
}

/** Only what the label left out: a declared figure is never overwritten. */
export const withMacros: {
  (missing: readonly Macro[], macros: Macros): (product: Product) => Product;
  (product: Product, missing: readonly Macro[], macros: Macros): Product;
} = dual(
  3,
  (product: Product, missing: readonly Macro[], macros: Macros): Product => ({
    ...product,
    proteinPer100: missing.includes('protéines') ? macros.proteinG : product.proteinPer100,
    carbPer100: missing.includes('glucides') ? macros.carbG : product.carbPer100,
    fatPer100: missing.includes('lipides') ? macros.fatG : product.fatPer100,
    fiberPer100: missing.includes('fibres') ? macros.fiberG : product.fiberPer100,
  }),
);
