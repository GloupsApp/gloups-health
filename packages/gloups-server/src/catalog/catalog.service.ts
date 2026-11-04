import { Effect } from 'effect';
import { eq } from 'drizzle-orm';
import * as tables from '../db/schema';
import { requireRow } from '../db/rows';
import { insertMeal } from '../meals/records';
import { NotFoundException } from '../http/errors';
import { ConfigService } from '../config';
import type { AdditiveRisk, Meal, MealType, NutrientFinding, ProductScore } from '@mioum/contracts';
import { groupProducts } from './grouping';
import { assessNutrients, mealTypeForHour, scoreProduct } from '@mioum/contracts';
import type { Database } from '../db/database';
import { PhotoStorageService } from '../analysis/photo-storage.service';
import { toDomainMeal } from '../days/mappers';
import { fetchAlternatives, fetchProduct, type Alternative, type CatalogProduct } from './openfoodfacts';
import { ProductMacrosService } from './macros.service';
import { CatalogImagesService } from './images.service';
import { fetchAdditives, type AdditiveFacts } from './additives';
import { alreadyLogged } from '../analysis/persist';

/** Products change rarely; a month-old copy is fine and saves a round trip. */
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Bumped whenever a new Open Food Facts field starts being read. A row written
 * before that never carries it, and no amount of waiting will fill it in.
 */
const PRODUCT_VERSION = 5;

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

export class CatalogService {
  constructor(
    private readonly db: Database,
    private readonly config: ConfigService,
    private readonly photos: PhotoStorageService,
    private readonly macros: ProductMacrosService,
    private readonly images: CatalogImagesService,
  ) {}

  async lookup(barcode: string): Promise<ProductView> {
    const cached = await Effect.runPromise(
      Effect.map(this.db.query.product.findFirst({ where: { barcode } }), (row) => row ?? null),
    );
    const usable = cached !== null && cached.version >= PRODUCT_VERSION;
    if (usable && Date.now() - cached.fetchedAt.getTime() < CACHE_TTL_MS) {
      return this.rate(await this.fill(toView(cached), cached.macrosFilled));
    }

    const fresh = await fetchProduct(barcode, this.userAgent());

    if (!fresh) {
      // Better a row missing the newer fields than no product at all.
      if (cached) return this.rate(toView(cached));

      // Open Food Facts throttles hard, and a throttled request looks exactly
      // like an unknown barcode. The French export sits in our own database
      // for precisely this: it has the name, the calories and the macros.
      const local = await Effect.runPromise(
        Effect.map(this.db.query.catalogEntry.findFirst({ where: { barcode } }), (row) => row ?? null),
      );
      if (local !== null) return this.rate(fromEntry(local));

      throw new NotFoundException('product_not_found');
    }

    const complete = await this.fill(fresh, false);
    await Effect.runPromise(
      Effect.map(
        this.db
          .insert(tables.product)
          .values({ barcode, ...toRow(complete), macrosFilled: complete !== fresh })
          .onConflictDoUpdate({
            target: tables.product.barcode,
            set: { ...toRow(complete), macrosFilled: complete !== fresh, fetchedAt: new Date() },
          })
          .returning(),
        (rows) => requireRow(rows[0]),
      ),
    );

    return this.rate(complete);
  }

  /**
   * What the label left out, read from the product itself and kept, so the
   * next person to scan it finds the line already there.
   */
  private async fill(product: CatalogProduct, already: boolean): Promise<CatalogProduct> {
    if (already) return product;

    const completed = await this.macros.complete(product).catch(() => null);
    if (completed === null) return product;

    await Effect.runPromise(
      Effect.map(
        this.db
          .update(tables.product)
          .set({
            proteinPer100: completed.proteinPer100,
            carbPer100: completed.carbPer100,
            fatPer100: completed.fatPer100,
            fiberPer100: completed.fiberPer100,
            macrosFilled: true,
          })
          .where(eq(tables.product.barcode, product.barcode))
          .returning(),
        (rows) => ({ count: rows.length }),
      ),
    );
    return completed;
  }

  /**
   * Products whose name contains what was typed, the shortest first: a search
   * for "nutella" wants the jar, not "Nutella biscuits sachet de 10".
   */
  async search(query: string, limit = 20): Promise<ProductView[]> {
    const rows = await Effect.runPromise(
      this.db.query.catalogEntry.findMany({
        where: { name: { ilike: `%${query}%` }, kcal: { gt: 0 } },
        limit: 300,
      }),
    );

    // The nightly grouping has already settled which fiche stands for which
    // product; what it has not seen yet is compared here, on the handful of
    // rows this search returned.
    const settled = new Map<string, (typeof rows)[number]>();
    const loose: (typeof rows)[number][] = [];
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

    const ranked = groupProducts([
      ...[...settled.values()].map((row) => ({ ...row, scans: audience.get(row.canonicalId!) ?? row.scans })),
      ...loose,
    ])
      .sort(
        (left, right) =>
          rank(right) - rank(left) ||
          (right.scans ?? 0) - (left.scans ?? 0) ||
          left.name.length - right.name.length,
      )
      .slice(0, limit);

    return Promise.all(ranked.map((row) => this.rate(fromEntry(row))));
  }

  /**
   * The additive verdicts come from the EFSA through the Open Food Facts
   * taxonomy, cached here: they change when a re-evaluation is published, not
   * when a product is scanned.
   */
  private async rate(product: CatalogProduct): Promise<ProductView> {
    const facts = await this.additiveFacts(product.additives);

    return {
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
        additives: facts.map((fact) => ({ code: fact.code, risk: fact.risk })),
        organic: product.organic,
      }),
    };
  }

  /**
   * Better-rated products off the same shelf, fetched on demand: a fiche is
   * useful without them, and the search costs a second round trip.
   */
  async alternatives(barcode: string): Promise<Alternative[]> {
    const product = await this.lookup(barcode);
    if (product.categories.length === 0 || product.nutriscoreGrade === null) return [];

    const better = await fetchAlternatives(product.categories, product.nutriscoreGrade, this.userAgent());
    return better.filter((candidate) => candidate.barcode !== barcode);
  }

  private async additiveFacts(codes: string[]): Promise<AdditiveFacts[]> {
    if (codes.length === 0) return [];

    const known = await Effect.runPromise(
      this.db.query.additive.findMany({ where: { code: { in: codes } } }),
    );
    const missing = codes.filter((code) => !known.some((row) => row.code === code));

    if (missing.length > 0) {
      const fetched = await fetchAdditives(missing, this.userAgent());
      if (fetched.length > 0) {
        await Effect.runPromise(
          Effect.map(
            this.db.insert(tables.additive).values(fetched).onConflictDoNothing().returning(),
            (rows) => ({ count: rows.length }),
          ),
        );
      }
      known.push(...fetched.map((fact) => ({ ...fact, fetchedAt: new Date() })));
    }

    // In the order the label lists them, and never dropping one we know nothing about.
    return codes.map((code) => {
      const row = known.find((candidate) => candidate.code === code);
      return row
        ? { code, name: row.name, risk: row.risk as AdditiveRisk, adi: row.adi, sourceUrl: row.sourceUrl }
        : { code, name: code.toUpperCase(), risk: 'unknown' as const, adi: null, sourceUrl: null };
    });
  }

  private userAgent(): string {
    return this.config.get('MIOUM_OFF_USER_AGENT', 'Mioum/0.1 (contact@mioum.app)');
  }

  async logProduct(input: {
    userId: string;
    barcode: string;
    grams: number;
    eatenAt: Date;
    mealType?: MealType;
    requestId?: string;
  }): Promise<{ meal: Meal }> {
    const already = await alreadyLogged(this.db, input.userId, input.requestId);
    if (already !== null) return { meal: already };

    const product = await this.lookup(input.barcode);
    const ratio = input.grams / 100;

    const kcal = Math.round(product.kcalPer100 * ratio);
    const proteinG = round1(product.proteinPer100 * ratio);
    const carbG = round1(product.carbPer100 * ratio);
    const fatG = round1(product.fatPer100 * ratio);
    const fiberG = round1(product.fiberPer100 * ratio);
    const mealType = input.mealType ?? mealTypeForHour(input.eatenAt.getUTCHours());
    const photoKey = await this.storePackaging(input.userId, input.barcode);

    const line = {
      name: product.brand ? `${product.name} (${product.brand})` : product.name,
      quantity: input.grams,
      unit: 'g',
      grams: input.grams,
      kcal,
      proteinG,
      carbG,
      fatG,
      fiberG,
      alcoholG: round1(product.alcoholPer100 * ratio),
      // A barcode is not a guess: there is nothing else this could be.
      alternatives: [],
      confidence: 1,
      position: 0,
    };

    const meal = await Effect.runPromise(
      this.db.transaction((tx) =>
        insertMeal(
          tx,
          {
            userId: input.userId,
            requestId: input.requestId ?? null,
            eatenAt: input.eatenAt,
            mealType: mealType.toUpperCase() as 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK',
            source: 'BARCODE',
            status: 'ANALYZED',
            title: product.name,
            totalKcal: kcal,
            kcalLow: kcal,
            kcalHigh: kcal,
            proteinG,
            carbG,
            fatG,
            fiberG,
          },
          [line],
          photoKey === undefined ? undefined : { key: photoKey, position: 0 },
        ),
      ),
    );

    return { meal: toDomainMeal(meal) };
  }

  /**
   * Copied rather than linked: an Open Food Facts URL can rot, and the journal
   * then serves every photo the same way whatever logged it.
   */
  /**
   * The meal keeps the packaging as its own photo, taken from the copy we
   * already hold: fetching it from Open Food Facts took fourteen seconds and
   * the meal was often saved without it.
   */
  private async storePackaging(userId: string, barcode: string): Promise<string | undefined> {
    try {
      const bytes = await this.images.bytes(barcode);
      if (bytes === null) return undefined;

      return await this.photos.save(userId, bytes, 'jpg');
    } catch {
      // A meal without its packaging shot is still a meal.
      return undefined;
    }
  }
}

function toRow(product: CatalogProduct) {
  return {
    name: product.name,
    brand: product.brand,
    sugarsPer100: product.sugarsPer100,
    satFatPer100: product.satFatPer100,
    saltPer100: product.saltPer100,
    nutriscoreGrade: product.nutriscoreGrade,
    nutriscorePoints: product.nutriscorePoints,
    novaGroup: product.novaGroup,
    additives: product.additives,
    organic: product.organic,
    allergens: product.allergens,
    ingredients: product.ingredients,
    categories: product.categories,
    beverage: product.beverage,
    version: PRODUCT_VERSION,
    kcalPer100: product.kcalPer100,
    proteinPer100: product.proteinPer100,
    carbPer100: product.carbPer100,
    fatPer100: product.fatPer100,
    fiberPer100: product.fiberPer100,
    alcoholPer100: product.alcoholPer100,
    servingG: product.servingG,
    packageG: product.packageG,
    imageUrl: product.imageUrl,
  };
}

/** How complete a catalogue row is: a rated product tells a person more. */
function rank(row: { grade: string | null; nova: number | null; brand: string | null }): number {
  return (row.grade === null ? 0 : 2) + (row.nova === null ? 0 : 1) + (row.brand === null ? 0 : 1);
}

function toView(row: typeof tables.product.$inferSelect): CatalogProduct {
  return {
    ...row,
    additives: row.additives ?? [],
    allergens: row.allergens ?? [],
    categories: row.categories ?? [],
  };
}

/**
 * A row of the French export as a product. It carries no picture, no shelves
 * and no ingredient list: it is what the export holds, which is enough to
 * count a portion and to rate it.
 */
function fromEntry(entry: {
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
}): CatalogProduct {
  const list = (value: string | null) =>
    (value ?? '')
      .split(',')
      .map((one) => one.trim().replace(/^[a-z]{2}:/, ''))
      .filter((one) => one.length > 0);

  return {
    barcode: entry.barcode,
    name: entry.name,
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
 * Four taps, no keypad: the portions people actually eat, ordered small to
 * large, with the declared serving highlighted when the packaging gives one.
 */
export function withPortions(product: CatalogProduct): PortionedProduct {
  const candidates: PortionSuggestion[] = [{ label: '100 g', grams: 100 }];

  if (product.servingG) {
    candidates.push({ label: `${format(product.servingG)} g`, grams: product.servingG });
  }
  if (product.packageG) {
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

function format(grams: number): string {
  return Number.isInteger(grams) ? String(grams) : grams.toFixed(1).replace('.', ',');
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
