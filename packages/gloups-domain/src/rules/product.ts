import * as Arr from 'effect/Array';
import { dual } from 'effect/Function';
import * as Num from 'effect/Number';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import { DAY_MS, Instant } from './calendar.ts';
import { groupProducts } from './grouping.ts';
import type { Language } from './language.ts';
import { declared, type Food } from './meal.ts';
import { assessNutrients, NutrientFinding } from './nutrient-levels.ts';
import { AdditiveRisk, ProductScore, scoreProduct } from './product-score.ts';

/** Products change rarely; a month-old copy is fine and saves a round trip. */
const CACHE_TTL_MS = 30 * DAY_MS;

/**
 * Bumped whenever a new Open Food Facts field starts being read. A row written
 * before that never carries it, and no amount of waiting will fill it in.
 */
export const PRODUCT_VERSION = 6;

const text = Schema.NullOr(Schema.String);
const figure = Schema.NullOr(Schema.Finite);

/** What a label says, under any name. */
const label = {
  barcode: Schema.String,
  brand: text,
  kcalPer100: Schema.Finite,
  proteinPer100: Schema.Finite,
  carbPer100: Schema.Finite,
  fatPer100: Schema.Finite,
  fiberPer100: Schema.Finite,
  /** Grams of ethanol; the label's calories already count them. */
  alcoholPer100: Schema.Finite,
  sugarsPer100: figure,
  satFatPer100: figure,
  saltPer100: figure,
  nutriscoreGrade: text,
  /** The official points behind the letter, the finer of the two. */
  nutriscorePoints: figure,
  novaGroup: figure,
  additives: Schema.Array(Schema.String),
  organic: Schema.Boolean,
  allergens: Schema.Array(Schema.String),
  ingredients: text,
  /** Open Food Facts shelves, narrowest first; alternatives walk outwards. */
  categories: Schema.Array(Schema.String),
  beverage: Schema.Boolean,
  servingG: figure,
  packageG: figure,
  imageUrl: text,
};

/** Shared by people who read either language, so both names stay side by side. */
const names = {
  /** The French name, or the label's own when there is none. */
  name: Schema.String,
  /** The English name, or the label's own. Null when neither is known. */
  nameEn: text,
};

export const Product = Schema.Struct({ ...label, ...names });
export type Product = typeof Product.Type;

/** A product kept from an earlier lookup. */
export const StoredProduct = Schema.Struct({
  product: Product,
  version: Schema.Int,
  fetchedAt: Instant,
  /** Whether what its label left out was asked for, so nobody asks twice. */
  macrosFilled: Schema.Boolean,
});
export type StoredProduct = typeof StoredProduct.Type;

/** A better-rated product off the same shelf. */
export const BetterProduct = Schema.Struct({
  barcode: Schema.String,
  ...names,
  brand: text,
  nutriscoreGrade: Schema.String,
  novaGroup: figure,
  kcalPer100: Schema.Finite,
  imageUrl: text,
});
export type BetterProduct = typeof BetterProduct.Type;

export const AdditiveFacts = Schema.Struct({
  code: Schema.String,
  name: Schema.String,
  risk: AdditiveRisk,
  adi: text,
  sourceUrl: text,
});
export type AdditiveFacts = typeof AdditiveFacts.Type;

export const PortionSuggestion = Schema.Struct({ label: Schema.String, grams: Schema.Finite });
export type PortionSuggestion = typeof PortionSuggestion.Type;

/** A product as one person reads it: named in their language, portioned and rated. */
export const ProductView = Schema.Struct({
  ...label,
  name: Schema.String,
  portions: Schema.Array(PortionSuggestion),
  /** Null when Open Food Facts has no Nutri-Score: no honest figure exists. */
  score: Schema.NullOr(ProductScore),
  additiveFacts: Schema.Array(AdditiveFacts),
  nutrients: Schema.Array(NutrientFinding),
});
export type ProductView = typeof ProductView.Type;

/** A row of the national catalogue. */
export const CatalogueEntry = Schema.Struct({
  barcode: Schema.String,
  name: Schema.String,
  brand: text,
  kcal: Schema.Finite,
  protein: figure,
  carb: figure,
  fat: figure,
  fiber: figure,
  sugars: figure,
  satFat: figure,
  salt: figure,
  grade: text,
  nova: figure,
  additives: text,
  allergens: text,
  organic: Schema.Boolean,
  servingG: figure,
  packageG: figure,
  imageUrl: text,
  /** The barcode its group of duplicates is named after, once the grouping has seen it. */
  canonicalId: text,
  scans: figure,
});
export type CatalogueEntry = typeof CatalogueEntry.Type;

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
    return language === 'en' && nameEn !== null && nameEn !== '' ? { ...rest, name: nameEn } : rest;
  },
);

export const isFresh: {
  (now: number): (cached: StoredProduct) => boolean;
  (cached: StoredProduct, now: number): boolean;
} = dual(
  2,
  (cached: StoredProduct, now: number): boolean =>
    cached.version >= PRODUCT_VERSION && now - cached.fetchedAt < CACHE_TTL_MS,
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
  (limit: number): <T extends CatalogueEntry>(rows: readonly T[]) => T[];
  <T extends CatalogueEntry>(rows: readonly T[], limit: number): T[];
} = dual(2, <T extends CatalogueEntry>(rows: readonly T[], limit: number): T[] => {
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
 * A row of the national catalogue as a product. It carries no picture, no shelves
 * and no ingredient list: it is what the export holds, which is enough to
 * count a portion and to rate it.
 */
export function fromEntry(entry: CatalogueEntry): Product {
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
    // The export carries no alcohol column.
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
        return { code, name: row.name, risk: row.risk, adi: row.adi, sourceUrl: row.sourceUrl };
      }
      const risk: AdditiveRisk = unread.has(code) ? 'unread' : 'unknown';
      return { code, name: Str.toUpperCase(code), risk, adi: null, sourceUrl: null };
    }),
);

/** What a scan shows, before it is named in the person's language. */
type RatedProduct = ProductView & Pick<Product, 'nameEn'>;

export const rateProduct: {
  (facts: readonly AdditiveFacts[]): (product: Product) => RatedProduct;
  (product: Product, facts: readonly AdditiveFacts[]): RatedProduct;
} = dual(2, (product: Product, facts: readonly AdditiveFacts[]): RatedProduct => ({
    ...product,
    portions: portionsOf(product),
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

/** This many grams of the product, as a meal holds it: declared values, no estimate. */
export const productPortion: {
  (grams: number): (product: Omit<Product, 'nameEn'>) => Food;
  (product: Omit<Product, 'nameEn'>, grams: number): Food;
} = dual(2, (product: Omit<Product, 'nameEn'>, grams: number): Food => {
  const ratio = grams / 100;
  return declared({
    name: product.brand === null || product.brand === '' ? product.name : `${product.name} (${product.brand})`,
    hidden: false,
    portion: {
      quantity: grams,
      unit: 'g',
      grams,
      kcal: Math.round(product.kcalPer100 * ratio),
      proteinG: Num.round(product.proteinPer100 * ratio, 1),
      carbG: Num.round(product.carbPer100 * ratio, 1),
      fatG: Num.round(product.fatPer100 * ratio, 1),
      fiberG: Num.round(product.fiberPer100 * ratio, 1),
      alcoholG: Num.round(product.alcoholPer100 * ratio, 1),
    },
  });
});

/**
 * Four taps, no keypad: the portions people actually eat, ordered small to
 * large, with the declared serving highlighted when the packaging gives one.
 */
export function portionsOf(product: Pick<Product, 'servingG' | 'packageG'>): PortionSuggestion[] {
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

  return [...unique.values()].sort((a, b) => a.grams - b.grams).slice(0, 4);
}

/** A weight the label gives: neither missing, nor zero, nor unreadable. */
function weighed(grams: number | null): grams is number {
  return grams !== null && grams !== 0 && !Number.isNaN(grams);
}

function format(grams: number): string {
  return Number.isInteger(grams) ? String(grams) : Str.replace(grams.toFixed(1), '.', ',');
}
