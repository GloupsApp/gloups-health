import { Array as Arr } from 'effect';
import { dual } from 'effect/Function';
import type { CatalogProduct } from './product';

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
export function missingMacros(product: CatalogProduct): string[] {
  if (product.kcalPer100 <= 0) return [];

  const out: string[] = [];
  if (product.proteinPer100 === 0 && product.carbPer100 === 0 && product.fatPer100 === 0) {
    out.push('protéines', 'glucides', 'lipides');
  }
  if (product.fiberPer100 === 0) out.push('fibres');
  return out;
}

export function knownMacros(product: CatalogProduct): string {
  const figures = [
    product.proteinPer100 > 0 ? `${product.proteinPer100} g de protéines` : '',
    product.carbPer100 > 0 ? `${product.carbPer100} g de glucides` : '',
    product.fatPer100 > 0 ? `${product.fatPer100} g de lipides` : '',
    product.fiberPer100 > 0 ? `${product.fiberPer100} g de fibres` : '',
  ];
  const known = Arr.filter(figures, (one) => one.length > 0);

  return known.length === 0 ? 'rien' : Arr.join(known, ', ');
}

/** Only what the label left out: a declared figure is never overwritten. */
export const withMacros: {
  (missing: readonly string[], macros: Macros): (product: CatalogProduct) => CatalogProduct;
  (product: CatalogProduct, missing: readonly string[], macros: Macros): CatalogProduct;
} = dual(
  3,
  (product: CatalogProduct, missing: readonly string[], macros: Macros): CatalogProduct => ({
    ...product,
    proteinPer100: missing.includes('protéines') ? macros.proteinG : product.proteinPer100,
    carbPer100: missing.includes('glucides') ? macros.carbG : product.carbPer100,
    fatPer100: missing.includes('lipides') ? macros.fatG : product.fatPer100,
    fiberPer100: missing.includes('fibres') ? macros.fiberG : product.fiberPer100,
  }),
);
