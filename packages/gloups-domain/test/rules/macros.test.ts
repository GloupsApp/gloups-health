import { describe, expect, it } from '@effect/vitest';

import { missingMacros, withMacros } from '../../src/rules/macros.ts';
import type { Product } from '../../src/rules/product.ts';

const product = (figures: Partial<Product>) =>
  ({ kcalPer100: 250, proteinPer100: 9, carbPer100: 45, fatPer100: 3, fiberPer100: 0, ...figures }) as Product;

describe('missingMacros', () => {
  it('reads a zero beside real calories as a line nobody filled in', () => {
    expect(missingMacros(product({}))).toEqual(['fibres']);
  });

  it('asks for all three when none was declared', () => {
    expect(missingMacros(product({ proteinPer100: 0, carbPer100: 0, fatPer100: 0, fiberPer100: 2 }))).toEqual([
      'protéines',
      'glucides',
      'lipides',
    ]);
  });

  it('asks nothing of a product without calories', () => {
    expect(missingMacros(product({ kcalPer100: 0 }))).toEqual([]);
  });
});

describe('withMacros', () => {
  it('never overwrites a declared figure', () => {
    const completed = withMacros(product({}), ['fibres'], { proteinG: 99, carbG: 99, fatG: 99, fiberG: 7 });

    expect(completed).toMatchObject({ proteinPer100: 9, carbPer100: 45, fatPer100: 3, fiberPer100: 7 });
  });
});
