import {
  assessNutrients,
  mealTypeForHour,
  scoreProduct,
  type AdditiveRisk,
  type MealType,
  type NutrientFinding,
  type ProductScore,
} from '@gloups/contracts';
import { Array as Arr, Number as Num, Option, String as Str } from 'effect';
import { dual } from 'effect/Function';
import type { Language } from '../../shared/domain/language';
import { localHour } from '../../shared/domain/local-hour';
import { groupProducts, type Entry } from './grouping';

/** Products change rarely; a month-old copy is fine and saves a round trip. */
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Bumped whenever a new Open Food Facts field starts being read. A row written
 * before that never carries it, and no amount of waiting will fill it in.
 */
export const PRODUCT_VERSION = 6;

export interface CatalogProduct {
  barcode: string;
  /** The French name, or the label's own when there is none. */
  name: string;
  /**
   * The English name, or the label's own: kept beside the French one, since
   * people who read either share the product. Null when neither is known.
   */
  nameEn: string | null;
  brand: string | null;
  kcalPer100: number;
  proteinPer100: number;
  carbPer100: number;
  fatPer100: number;
  fiberPer100: number;
  /** Grams of ethanol; the label's calories already count them. */
  alcoholPer100: number;
  sugarsPer100: number | null;
  satFatPer100: number | null;
  saltPer100: number | null;
  nutriscoreGrade: string | null;
  /** The official points behind the letter, the finer of the two. */
  nutriscorePoints: number | null;
  novaGroup: number | null;
  additives: string[];
  organic: boolean;
  allergens: string[];
  ingredients: string | null;
  /** Open Food Facts shelves, narrowest first; alternatives walk outwards. */
  categories: string[];
  beverage: boolean;
  servingG: number | null;
  packageG: number | null;
  imageUrl: string | null;
}

export interface Alternative {
  barcode: string;
  name: string;
  nameEn: string | null;
  brand: string | null;
  nutriscoreGrade: string;
  novaGroup: number | null;
  kcalPer100: number;
  imageUrl: string | null;
}

export interface AdditiveFacts {
  code: string;
  name: string;
  risk: AdditiveRisk;
  adi: string | null;
  sourceUrl: string | null;
}

export interface PortionSuggestion {
  label: string;
  grams: number;
}

export interface PortionedProduct extends CatalogProduct {
  portions: PortionSuggestion[];
}

export interface ProductView extends PortionedProduct {
  /** Null when Open Food Facts has no Nutri-Score: no honest figure exists. */
  score: ProductScore | null;
  additiveFacts: AdditiveFacts[];
  nutrients: NutrientFinding[];
}

/** A row kept from an earlier lookup. */
export interface CachedProduct {
  readonly product: CatalogProduct;
  readonly version: number;
  readonly fetchedAt: Date;
  readonly macrosFilled: boolean;
}

/** A row of the French export. */
export interface CatalogEntry extends Entry {
  barcode: string;
  name: string;
  brand: string | null;
  kcal: number;
  protein: number | null;
  carb: number | null;
  fat: number | null;
  fiber: number | null;
  sugars: number | null;
  satFat: number | null;
  salt: number | null;
  grade: string | null;
  nova: number | null;
  additives: string | null;
  allergens: string | null;
  organic: boolean;
  servingG: number | null;
  packageG: number | null;
  imageUrl: string | null;
  canonicalId: string | null;
  scans: number | null;
}

/**
 * The product as one person reads it: its name in their language, the
 * French one when there is no other. The other name stays here.
 */
export const named: {
  (language: Language): <T extends { name: string; nameEn: string | null }>(product: T) => Omit<T, 'nameEn'>;
  <T extends { name: string; nameEn: string | null }>(product: T, language: Language): Omit<T, 'nameEn'>;
} = dual(
  2,
  <T extends { name: string; nameEn: string | null }>(product: T, language: Language): Omit<T, 'nameEn'> => {
    const { nameEn, ...rest } = product;
    return language === 'en' && typeof nameEn === 'string' && nameEn !== '' ? { ...rest, name: nameEn } : rest;
  },
);

export const isFresh: {
  (now: number): (cached: CachedProduct) => boolean;
  (cached: CachedProduct, now: number): boolean;
} = dual(
  2,
  (cached: CachedProduct, now: number): boolean =>
    cached.version >= PRODUCT_VERSION && now - cached.fetchedAt.getTime() < CACHE_TTL_MS,
);

/** A barcode is 8, 12, 13 or 14 digits depending on the standard. */
export function isValidBarcode(code: string): boolean {
  return /^\d{8}$|^\d{12,14}$/.test(code);
}

/** How complete a catalogue row is: a rated product tells a person more. */
function rank(row: { grade: string | null; nova: number | null; brand: string | null }): number {
  return (row.grade === null ? 0 : 2) + (row.nova === null ? 0 : 1) + (row.brand === null ? 0 : 1);
}

/**
 * The nightly grouping has already settled which fiche stands for which
 * product; what it has not seen yet is compared here, on the handful of rows
 * this search returned.
 */
export const rankEntries: {
  (limit: number): <T extends CatalogEntry>(rows: readonly T[]) => T[];
  <T extends CatalogEntry>(rows: readonly T[], limit: number): T[];
} = dual(2, <T extends CatalogEntry>(rows: readonly T[], limit: number): T[] => {
  const settled = new Map<string, T>();
  const loose: T[] = [];
  const audience = new Map<string, number>();
  for (const row of rows) {
    if (row.canonicalId === null) {
      loose.push(row);
      continue;
    }
    const kept = settled.get(row.canonicalId);
    // The fiche the group is named after, when the search happened to return
    // it; otherwise the fullest of the variants that did come back.
    if (kept === undefined || row.barcode === row.canonicalId) settled.set(row.canonicalId, row);
    // The whole group's audience, even when only one of its fiches matched.
    audience.set(row.canonicalId, (audience.get(row.canonicalId) ?? 0) + (row.scans ?? 0));
  }

  return groupProducts([
    ...Arr.map([...settled.values()], (row) => ({
      ...row,
      scans: audience.get(row.canonicalId ?? '') ?? row.scans,
    })),
    ...loose,
  ])
    .sort(
      (left, right) =>
        rank(right) - rank(left) ||
        (right.scans ?? 0) - (left.scans ?? 0) ||
        left.name.length - right.name.length,
    )
    .slice(0, limit);
});

/**
 * A row of the French export as a product. It carries no picture, no shelves
 * and no ingredient list: it is what the export holds, which is enough to
 * count a portion and to rate it.
 */
export function fromEntry(entry: CatalogEntry): CatalogProduct {
  const list = (value: string | null) =>
    Arr.filter(
      Arr.map(Str.split(value ?? '', ','), (one) => Str.replace(Str.trim(one), /^[a-z]{2}:/, '')),
      (one) => one.length > 0,
    );

  return {
    barcode: entry.barcode,
    name: entry.name,
    // The export is the French one.
    nameEn: null,
    brand: entry.brand,
    kcalPer100: entry.kcal,
    proteinPer100: entry.protein ?? 0,
    carbPer100: entry.carb ?? 0,
    fatPer100: entry.fat ?? 0,
    fiberPer100: entry.fiber ?? 0,
    // The French export carries no alcohol column.
    alcoholPer100: 0,
    sugarsPer100: entry.sugars,
    satFatPer100: entry.satFat,
    saltPer100: entry.salt,
    nutriscoreGrade: /^[a-e]$/.test(entry.grade ?? '') ? entry.grade : null,
    nutriscorePoints: null,
    novaGroup: entry.nova,
    additives: list(entry.additives),
    organic: entry.organic,
    allergens: list(entry.allergens),
    ingredients: null,
    categories: [],
    beverage: false,
    servingG: entry.servingG,
    packageG: entry.packageG,
    imageUrl: entry.imageUrl,
  };
}

/**
 * In the order the label lists them, and never dropping one we know nothing
 * about. A code in `unread` could not be asked about, which is not the same as
 * the EFSA having nothing to say.
 */
export const orderFacts: {
  (known: readonly AdditiveFacts[], unread?: ReadonlySet<string>): (codes: readonly string[]) => AdditiveFacts[];
  (codes: readonly string[], known: readonly AdditiveFacts[], unread?: ReadonlySet<string>): AdditiveFacts[];
} = dual(
  // The codes and the known facts are both lists; the unread codes are a set.
  (args) => Arr.isArray(args[1]),
  (codes: readonly string[], known: readonly AdditiveFacts[], unread: ReadonlySet<string> = new Set()): AdditiveFacts[] =>
    Arr.map(codes, (code) => {
      const found = Arr.findFirst(known, (candidate) => candidate.code === code);
      if (Option.isSome(found)) {
        const row = found.value;
        return { code, name: row.name, risk: row.risk as AdditiveRisk, adi: row.adi, sourceUrl: row.sourceUrl };
      }
      const risk: AdditiveRisk = unread.has(code) ? 'unread' : 'unknown';
      return { code, name: Str.toUpperCase(code), risk, adi: null, sourceUrl: null };
    }),
);

export const rateProduct: {
  (facts: AdditiveFacts[]): (product: CatalogProduct) => ProductView;
  (product: CatalogProduct, facts: AdditiveFacts[]): ProductView;
} = dual(2, (product: CatalogProduct, facts: AdditiveFacts[]): ProductView => ({
    ...withPortions(product),
    additiveFacts: facts,
    nutrients: assessNutrients({
      energyKcal: product.kcalPer100,
      sugars: product.sugarsPer100,
      saturatedFat: product.satFatPer100,
      fat: product.fatPer100,
      salt: product.saltPer100,
      fiber: product.fiberPer100,
      protein: product.proteinPer100,
      beverage: product.beverage,
    }),
    score: scoreProduct({
      nutriscoreGrade: product.nutriscoreGrade,
      novaGroup: product.novaGroup,
      additives: Arr.map(facts, (fact) => ({ code: fact.code, risk: fact.risk })),
      organic: product.organic,
    }),
}));

export interface ProductMeal {
  readonly title: string;
  readonly mealType: MealType;
  readonly totalKcal: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
  readonly line: {
    readonly name: string;
    readonly quantity: number;
    readonly unit: string;
    readonly grams: number;
    readonly kcal: number;
    readonly proteinG: number;
    readonly carbG: number;
    readonly fatG: number;
    readonly fiberG: number;
    readonly alcoholG: number;
  };
}

/** The product as a meal of the journal, weighed out to the grams eaten. */
export const productMeal: {
  (
    grams: number,
    eatenAt: Date,
    mealType: MealType | undefined,
    timeZone: string,
  ): (product: Omit<ProductView, 'nameEn'>) => ProductMeal;
  (
    product: Omit<ProductView, 'nameEn'>,
    grams: number,
    eatenAt: Date,
    mealType: MealType | undefined,
    timeZone: string,
  ): ProductMeal;
} = dual(5, (
  product: Omit<ProductView, 'nameEn'>,
  grams: number,
  eatenAt: Date,
  mealType: MealType | undefined,
  timeZone: string,
): ProductMeal => {
  const ratio = grams / 100;
  const kcal = Math.round(product.kcalPer100 * ratio);
  const proteinG = round1(product.proteinPer100 * ratio);
  const carbG = round1(product.carbPer100 * ratio);
  const fatG = round1(product.fatPer100 * ratio);
  const fiberG = round1(product.fiberPer100 * ratio);
  return {
    title: product.name,
    mealType: mealType ?? mealTypeForHour(localHour(eatenAt, timeZone)),
    totalKcal: kcal,
    proteinG,
    carbG,
    fatG,
    fiberG,
    line: {
      name: typeof product.brand === 'string' && product.brand !== '' ? `${product.name} (${product.brand})` : product.name,
      quantity: grams,
      unit: 'g',
      grams,
      kcal,
      proteinG,
      carbG,
      fatG,
      fiberG,
      alcoholG: round1(product.alcoholPer100 * ratio),
    },
  };
});

/**
 * Four taps, no keypad: the portions people actually eat, ordered small to
 * large, with the declared serving highlighted when the packaging gives one.
 */
export function withPortions(product: CatalogProduct): PortionedProduct {
  const candidates: PortionSuggestion[] = [{ label: '100 g', grams: 100 }];

  if (weighed(product.servingG)) {
    candidates.push({ label: `${format(product.servingG)} g`, grams: product.servingG });
  }
  if (weighed(product.packageG)) {
    candidates.push({ label: `${format(product.packageG)} g`, grams: product.packageG });
    if (product.packageG >= 200) {
      const half = Math.round(product.packageG / 2);
      candidates.push({ label: `${format(half)} g`, grams: half });
    }
  }

  const unique = new Map<number, PortionSuggestion>();
  for (const candidate of candidates) {
    unique.set(candidate.grams, candidate);
  }

  return {
    ...product,
    portions: [...unique.values()].sort((a, b) => a.grams - b.grams).slice(0, 4),
  };
}

/** A weight the label gives: neither missing, nor zero, nor unreadable. */
function weighed(grams: number | null | undefined): grams is number {
  return grams !== null && grams !== undefined && grams !== 0 && !Number.isNaN(grams);
}

function format(grams: number): string {
  return Number.isInteger(grams) ? String(grams) : Str.replace(grams.toFixed(1), '.', ',');
}

function round1(value: number): number {
  return Num.round(value, 1);
}
