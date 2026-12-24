import { describe, expect, it } from "@effect/vitest";
import type { AdditiveRisk } from "@gloups/domain/rules/product-score";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";

import { productRows, scaleOf } from "../../src/format/nutrients.ts";
import type { Rated } from "../../src/format/nutrients.ts";

const PLAIN: Rated = {
  additiveFacts: [],
  novaGroup: null,
  nutrients: [],
  organic: false,
};

const withAdditives = (
  ...risks: readonly (readonly [string, AdditiveRisk])[]
): Rated => ({
  ...PLAIN,
  additiveFacts: Arr.map(risks, ([code, risk]) => ({
    adi: null,
    code,
    name: code,
    risk,
    sourceUrl: null,
  })),
});

const additives = (product: Rated, language: "en" | "fr") =>
  Option.getOrThrow(Arr.head(productRows(product, language)));

describe("the additive row", () => {
  it.each([
    {
      english: { detail: "None to watch", level: "CLEAR" },
      french: { detail: "Aucun à surveiller", level: "SANS ALERTE" },
      name: "is clear only when every verdict was read and none is flagged",
      product: withAdditives(["e330", "none"], ["e322", "unknown"]),
      tone: "good",
    },
    {
      english: { detail: "Not checked yet", level: "UNCHECKED" },
      french: { detail: "Pas encore vérifié", level: "NON VÉRIFIÉ" },
      name: "says it is unchecked when no verdict could be read",
      product: withAdditives(["e471", "unread"]),
      tone: "watch",
    },
    {
      english: {
        detail: "None to watch, 2 unchecked",
        level: "UNCHECKED",
      },
      french: {
        detail: "Aucun à surveiller, 2 non vérifiés",
        level: "NON VÉRIFIÉ",
      },
      name: "never calls the rest clear when only some were read",
      product: withAdditives(
        ["e330", "none"],
        ["e471", "unread"],
        ["e472", "unread"]
      ),
      tone: "watch",
    },
    {
      english: {
        detail: "E250 to watch, 1 unchecked",
        level: "WATCH",
      },
      french: {
        detail: "E250 à surveiller, 1 non vérifié",
        level: "À SURVEILLER",
      },
      name: "still names a flagged additive, and counts the unchecked ones",
      product: withAdditives(["e250", "high"], ["e471", "unread"]),
      tone: "bad",
    },
  ])("$name", ({ english, french, product, tone }) => {
    expect(additives(product, "en")).toMatchObject({ ...english, tone });
    expect(additives(product, "fr")).toMatchObject({ ...french, tone });
  });
});

it("lists the nutrients, the processing, the additives, then the label", () => {
  const rows = productRows(
    {
      ...withAdditives(["e330", "none"]),
      novaGroup: 4,
      nutrients: [
        { key: "sugars", level: "high", tone: "bad", value: 23.46 },
        { key: "energy", level: "moderate", tone: "watch", value: 250 },
        { key: "fiber", level: "moderate", tone: "good", value: 4 },
      ],
      organic: true,
    },
    "fr"
  );

  expect(
    Arr.map(rows, ({ detail, key, level, nutrient, tone }) => [
      key,
      nutrient,
      level,
      detail,
      tone,
    ])
  ).toStrictEqual([
    ["sugars", "sugars", "ÉLEVÉ", "23,5 g pour 100\u00A0g", "bad"],
    ["energy", "energy", "MOYEN", "250 kcal pour 100\u00A0g", "watch"],
    ["fiber", "fiber", "SOURCE", "4 g pour 100\u00A0g", "good"],
    ["nova", null, "NOVA 4", "Ultra-transformé (NOVA 4 sur 4)", "watch"],
    ["additives", null, "SANS ALERTE", "Aucun à surveiller", "good"],
    ["organic", null, "BIO", "Certifié par un label officiel", "good"],
  ]);
});

it("shows a drink the marks it is judged on, half those of a food", () => {
  const marks = Arr.map(["sugars", "salt", "energy"] as const, (key) =>
    Arr.map([false, true], (beverage) => {
      const { high, low } = scaleOf({ beverage, key });

      return [low, high];
    })
  );

  expect(marks).toStrictEqual([
    [
      [5, 22.5],
      [2.5, 11.25],
    ],
    [
      [0.3, 1.5],
      [0.3, 0.75],
    ],
    [
      [100, 400],
      [50, 200],
    ],
  ]);
});
