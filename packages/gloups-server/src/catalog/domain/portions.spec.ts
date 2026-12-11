import { describe, expect, it } from 'bun:test';
import { Array as Arr } from 'effect';
import { withPortions, type CatalogProduct } from './product';

const base: CatalogProduct = {
  barcode: '1',
  name: 'Skyr nature',
  nameEn: null,
  brand: 'Danone',
  kcalPer100: 64,
  proteinPer100: 11,
  carbPer100: 4,
  fatPer100: 0.2,
  fiberPer100: 0,
  sugarsPer100: null,
  satFatPer100: null,
  saltPer100: null,
  alcoholPer100: 0,
  nutriscoreGrade: null,
  nutriscorePoints: null,
  novaGroup: null,
  additives: [],
  organic: false,
  allergens: [],
  ingredients: null,
  categories: [],
  beverage: false,
  servingG: null,
  packageG: null,
  imageUrl: null,
};

describe('withPortions', () => {
  it('always offers 100 g', () => {
    expect(withPortions(base).portions).toEqual([{ label: '100 g', grams: 100 }]);
  });

  it('adds the declared serving and the whole package, smallest first', () => {
    const portions = withPortions({ ...base, servingG: 150, packageG: 450 }).portions;
    expect(Arr.map(portions, (portion) => portion.grams)).toEqual([100, 150, 225, 450]);
  });

  it('skips the half package when the package is small', () => {
    const portions = withPortions({ ...base, packageG: 125 }).portions;
    expect(Arr.map(portions, (portion) => portion.grams)).toEqual([100, 125]);
  });

  it('never repeats the same amount twice', () => {
    const portions = withPortions({ ...base, servingG: 100, packageG: 100 }).portions;
    expect(portions).toHaveLength(1);
  });

  it('caps the list at four choices', () => {
    const portions = withPortions({ ...base, servingG: 30, packageG: 1000 }).portions;
    expect(portions.length).toBeLessThanOrEqual(4);
  });
});
