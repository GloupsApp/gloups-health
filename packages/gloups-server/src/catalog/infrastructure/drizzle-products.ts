import { eq, sql } from 'drizzle-orm';
import { Array as Arr, Effect, Layer, String as Str } from 'effect';
import { pipe } from 'effect/Function';
import { Database } from '../../db/database';
import * as tables from '../../db/schema';
import { Products } from '../application/products';
import type { Macros } from '../domain/macros';
import {
  PRODUCT_VERSION,
  type AdditiveFacts,
  type CatalogProduct,
} from '../domain/product';

/** A pattern that matches the words as typed: a percent sign, an underscore or a backslash stops being a wildcard. */
export function containsPattern(query: string): string {
  // `$&` is the character matched, so each one comes out behind a backslash.
  return `%${pipe(query, Str.toLowerCase, Str.replaceAll(/[\\%_]/g, '\\$&'))}%`;
}

function toRow(product: CatalogProduct) {
  return {
    name: product.name,
    nameEn: product.nameEn,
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

function toView(row: typeof tables.product.$inferSelect): CatalogProduct {
  return {
    ...row,
    additives: row.additives ?? [],
    allergens: row.allergens ?? [],
    categories: row.categories ?? [],
  };
}

export const productsLayer = Layer.effect(
  Products,
  Effect.gen(function* () {
    const db = yield* Database;

    const findCached = (barcode: string) =>
      db.query.product.findFirst({ where: { barcode } }).pipe(
        Effect.map((row) =>
          row === undefined
            ? undefined
            : {
                product: toView(row),
                version: row.version,
                fetchedAt: row.fetchedAt,
                macrosFilled: row.macrosFilled,
              },
        ),
        Effect.orDie,
      );

    const save = (product: CatalogProduct, macrosFilled: boolean, now: Date) =>
      db
        .insert(tables.product)
        .values({ barcode: product.barcode, ...toRow(product), macrosFilled })
        .onConflictDoUpdate({
          target: tables.product.barcode,
          set: { ...toRow(product), macrosFilled, fetchedAt: now },
        })
        .pipe(Effect.asVoid, Effect.orDie);

    const saveMacros = (barcode: string, macros: Macros) =>
      db
        .update(tables.product)
        .set({
          proteinPer100: macros.proteinG,
          carbPer100: macros.carbG,
          fatPer100: macros.fatG,
          fiberPer100: macros.fiberG,
          macrosFilled: true,
        })
        .where(eq(tables.product.barcode, barcode))
        .pipe(Effect.asVoid, Effect.orDie);

    const findEntry = (barcode: string) =>
      db.query.catalogEntry.findFirst({ where: { barcode } }).pipe(Effect.orDie);

    const searchEntries = (query: string) =>
      db.query.catalogEntry
        .findMany({
          where: {
            // lower(name) is what the trigram index holds.
            RAW: (entry) => sql`lower(${entry.name}) like ${containsPattern(query)}`,
            kcal: { gt: 0 },
          },
          limit: 300,
        })
        .pipe(Effect.orDie);

    const knownAdditives = (codes: readonly string[]) =>
      db.query.additive.findMany({ where: { code: { in: [...codes] } } }).pipe(
        Effect.map((rows): AdditiveFacts[] => Arr.map(rows, (row) => ({ ...row, risk: row.risk as AdditiveFacts['risk'] }))),
        Effect.orDie,
      );

    const saveAdditives = (facts: readonly AdditiveFacts[]) =>
      db.insert(tables.additive).values([...facts]).onConflictDoNothing().pipe(Effect.asVoid, Effect.orDie);

    return Products.of({ findCached, save, saveMacros, findEntry, searchEntries, knownAdditives, saveAdditives });
  }),
);
