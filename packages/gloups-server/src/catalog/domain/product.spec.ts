import { describe, expect, it } from 'bun:test';
import { DateTime } from 'effect';
import {
  fromEntry,
  isFresh,
  named,
  orderFacts,
  PRODUCT_VERSION,
  productMeal,
  type CatalogEntry,
  type CatalogProduct,
  type ProductView,
} from './product';

const DAY = 86_400_000;
const cached = (version: number, age: number) => ({
  product: {} as CatalogProduct,
  version,
  fetchedAt: DateTime.makeUnsafe(1_000 * DAY - age).pipe(DateTime.toDateUtc),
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
  } as CatalogEntry;

  it('counts a missing figure as zero and strips the language of a tag', () => {
    expect(fromEntry(entry)).toMatchObject({ proteinPer100: 0, carbPer100: 4, additives: ['e330', 'e101'] });
  });

  it('refuses a grade that is not one', () => {
    expect(fromEntry(entry).nutriscoreGrade).toBeNull();
  });
});

describe('productMeal moment', () => {
  const scanned = DateTime.makeUnsafe('2026-09-10T18:30:00Z').pipe(DateTime.toDateUtc);
  const product = { name: 'Skyr', brand: null, kcalPer100: 64 } as ProductView;

  it('reads the hour on the person’s clock, not the server’s', () => {
    expect(productMeal(product, 100, scanned, undefined, 'Europe/Paris').mealType).toBe('dinner');
    expect(productMeal(product, 100, scanned, undefined, 'America/New_York').mealType).toBe('lunch');
    expect(productMeal(product, 100, scanned, undefined, 'Asia/Tokyo').mealType).toBe('breakfast');
  });
});

describe('productMeal', () => {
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
    const eatenAt = DateTime.makeUnsafe('2026-09-10T12:00:00Z').pipe(DateTime.toDateUtc);
    const meal = productMeal(product, 150, eatenAt, 'snack', 'Europe/Paris');

    expect(meal).toMatchObject({ mealType: 'snack', totalKcal: 96, proteinG: 16.5, fatG: 0.3 });
    expect(meal.line).toMatchObject({ name: 'Skyr (Danone)', quantity: 150, unit: 'g', grams: 150 });
  });
});
