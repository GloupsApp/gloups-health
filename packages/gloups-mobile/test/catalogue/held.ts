// The catalogue a phone holds, for the pages that only read from it.
import type { ProductView } from "@gloups/domain/rules/product";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { OfflineCatalogue } from "../../src/catalogue/services/OfflineCatalogue.ts";

/** A product of an invented brand, with a picture of its packaging. */
export const biscuits: ProductView = {
  additiveFacts: [],
  additives: [],
  alcoholPer100: 0,
  allergens: [],
  barcode: "3017620422003",
  beverage: false,
  brand: "Synthetic Biscuits",
  carbPer100: 60,
  categories: [],
  fatPer100: 20,
  fiberPer100: 5,
  imageUrl: "https://images.example.test/biscuits.jpg",
  ingredients: null,
  kcalPer100: 450,
  name: "Oat biscuits",
  novaGroup: null,
  nutrients: [],
  nutriscoreGrade: null,
  nutriscorePoints: null,
  organic: false,
  packageG: null,
  portions: [],
  proteinPer100: 8,
  saltPer100: null,
  satFatPer100: null,
  score: null,
  servingG: null,
  sugarsPer100: null,
};

/** Holds `products`, and downloads nothing. */
export const holding = (products: readonly ProductView[]) =>
  Layer.succeed(
    OfflineCatalogue,
    OfflineCatalogue.of({
      fetch: () => Effect.void,
      lookup: (barcode) =>
        Effect.succeed(
          Arr.findFirst(products, (one) => one.barcode === barcode).pipe(
            Option.getOrNull
          )
        ),
      remove: Effect.void,
      search: (text) =>
        Effect.succeed(
          Arr.filter(products, ({ name }) =>
            Str.includes(Str.toLowerCase(text))(Str.toLowerCase(name))
          )
        ),
      state: Stream.never,
    })
  );
