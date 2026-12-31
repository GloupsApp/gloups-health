import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';

import {
  type CatalogueEntry,
  fromEntry,
  isFresh,
  named,
  orderFacts,
  portionsOf,
  type Product,
  PRODUCT_VERSION,
  productPortion,
  type ProductView,
  rankEntries,
  rateProduct,
} from '../../src/rules/product.ts';

const DAY = 86_400_000;
const cached = (version: number, age: number) => ({
  product: {} as Product,
  version,
  fetchedAt: 1_000 * DAY - age,
  macrosFilled: false,
});

describe('named', () => {
  const both = { barcode: '1', name: 'Skyr nature', nameEn: 'Plain skyr' };

  it('names a product in French for French, and sends no second name', () => {
    expect(named(both, 'fr')).toEqual({ barcode: '1', name: 'Skyr nature' });
  });

  it('names it in English for English', () => {
    expect(named(both, 'en')).toEqual({ barcode: '1', name: 'Plain skyr' });
  });

  it('falls back on the French name when there is no English one', () => {
    expect(named({ ...both, nameEn: null }, 'en')).toEqual({ barcode: '1', name: 'Skyr nature' });
  });
});

describe('isFresh', () => {
  it('trusts a recent copy of the current version', () => {
    expect(isFresh(cached(PRODUCT_VERSION, 29 * DAY), 1_000 * DAY)).toBe(true);
  });

  it('refuses a copy past its month', () => {
    expect(isFresh(cached(PRODUCT_VERSION, 31 * DAY), 1_000 * DAY)).toBe(false);
  });

  it('refuses a copy from before a field was read, however recent', () => {
    expect(isFresh(cached(PRODUCT_VERSION - 1, 0), 1_000 * DAY)).toBe(false);
  });
});

describe('orderFacts', () => {
  const known = [{ code: 'e330', name: 'Acide citrique', risk: 'none', adi: null, sourceUrl: null }] as never;

  it('keeps the order of the label and never drops an unknown additive', () => {
    expect(orderFacts(['e999', 'e330'], known)).toEqual([
      { code: 'e999', name: 'E999', risk: 'unknown', adi: null, sourceUrl: null },
      { code: 'e330', name: 'Acide citrique', risk: 'none', adi: null, sourceUrl: null },
    ]);
  });
});

describe('fromEntry', () => {
  const entry = {
    barcode: '1',
    name: 'Skyr',
    brand: null,
    kcal: 64,
    protein: null,
    carb: 4,
    fat: null,
    fiber: null,
    sugars: null,
    satFat: null,
    salt: null,
    grade: 'z',
    nova: null,
    additives: 'en:e330, en:e101',
    allergens: null,
    organic: false,
    servingG: null,
    packageG: null,
    imageUrl: null,
    canonicalId: null,
    scans: null,
  } as CatalogueEntry;

  it('counts a missing figure as zero and strips the language of a tag', () => {
    expect(fromEntry(entry)).toMatchObject({ proteinPer100: 0, carbPer100: 4, additives: ['e330', 'e101'] });
  });

  it('refuses a grade that is not one', () => {
    expect(fromEntry(entry).nutriscoreGrade).toBeNull();
  });
});

describe('productPortion', () => {
  const product = {
    name: 'Skyr',
    brand: 'Danone',
    kcalPer100: 64,
    proteinPer100: 11,
    carbPer100: 4,
    fatPer100: 0.2,
    fiberPer100: 0,
    alcoholPer100: 0,
  } as ProductView;

  it('weighs the figures out to the grams eaten', () => {
    expect(productPortion(product, 150)).toEqual({
      name: 'Skyr (Danone)',
      hidden: false,
      confidence: 1,
      alternatives: [],
      portion: {
        quantity: 150,
        unit: 'g',
        grams: 150,
        kcal: 96,
        proteinG: 16.5,
        carbG: 6,
        fatG: 0.3,
        fiberG: 0,
        alcoholG: 0,
      },
    });
  });

  it('names a product without a brand by its name alone', () => {
    expect(productPortion({ ...product, brand: null }, 100).name).toBe('Skyr');
    expect(productPortion({ ...product, brand: '' }, 100).name).toBe('Skyr');
  });
});

const base: Product = {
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

describe('portionsOf', () => {
  it('always offers 100 g', () => {
    expect(portionsOf(base)).toEqual([{ label: '100 g', grams: 100 }]);
  });

  it('adds the declared serving and the whole package, smallest first', () => {
    const portions = portionsOf({ ...base, servingG: 150, packageG: 450 });
    expect(Arr.map(portions, (portion) => portion.grams)).toEqual([100, 150, 225, 450]);
  });

  it('skips the half package when the package is small', () => {
    const portions = portionsOf({ ...base, packageG: 125 });
    expect(Arr.map(portions, (portion) => portion.grams)).toEqual([100, 125]);
  });

  it('never repeats the same amount twice', () => {
    const portions = portionsOf({ ...base, servingG: 100, packageG: 100 });
    expect(portions).toHaveLength(1);
  });

  it('caps the list at four choices', () => {
    const portions = portionsOf({ ...base, servingG: 30, packageG: 1000 });
    expect(portions.length).toBeLessThanOrEqual(4);
  });
});

describe('rateProduct', () => {
  it('rates, portions and reads the nutrients of what the label says', () => {
    const rated = rateProduct({ ...base, nutriscoreGrade: 'a', novaGroup: 1, servingG: 150 }, []);

    expect(rated).toMatchObject({ name: 'Skyr nature', nameEn: null, score: { value: 90, band: 'excellent' } });
    expect(Arr.map(rated.portions, (portion) => portion.grams)).toEqual([100, 150]);
    expect(Arr.map(rated.nutrients, (one) => one.key)).toContain('protein');
  });

  it('has no score to give without a grade', () => {
    expect(rateProduct(base, []).score).toBeNull();
  });
});

describe('rankEntries', () => {
  const entry = (barcode: string, name: string, extra: Partial<CatalogueEntry> = {}): CatalogueEntry => ({
    barcode,
    name,
    brand: null,
    kcal: 100,
    protein: null,
    carb: null,
    fat: null,
    fiber: null,
    sugars: null,
    satFat: null,
    salt: null,
    grade: null,
    nova: null,
    additives: null,
    allergens: null,
    organic: false,
    servingG: null,
    packageG: null,
    imageUrl: null,
    canonicalId: null,
    scans: null,
    ...extra,
  });
  const names = (rows: readonly CatalogueEntry[], limit = 20) =>
    Arr.map(rankEntries(rows, limit), (row) => row.name);

  it('keeps one fiche of a group, the one it is named after, with the audience of all', () => {
    const rows = [
      entry('2', 'Nutella 400 g', { canonicalId: '1', scans: 60 }),
      entry('1', 'Nutella', { canonicalId: '1', scans: 50 }),
      entry('3', 'Confiture', { canonicalId: '3', scans: 100 }),
    ];

    expect(names(rows)).toEqual(['Nutella', 'Confiture']);
    expect(rankEntries(rows, 1)[0]?.scans).toBe(110);
  });

  it('puts a rated product first, then the most scanned, then the shortest name', () => {
    const rows = [
      entry('1', 'Miel de lavande'),
      entry('2', 'Compote', { scans: 5 }),
      entry('3', 'Yaourt', { grade: 'b' }),
      entry('4', 'Farine'),
    ];

    expect(names(rows)).toEqual(['Yaourt', 'Compote', 'Farine', 'Miel de lavande']);
  });
});
