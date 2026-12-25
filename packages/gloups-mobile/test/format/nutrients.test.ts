import { describe, expect, it } from "@effect/vitest";
import type { AdditiveRisk } from "@gloups/domain/rules/product-score";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";

import {
  opinionsOn,
  productRows,
  scaleOf,
} from "../../src/format/nutrients.ts";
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
      english: {
        detail: "EFSA sees no risk of eating too much",
        level: "CLEAR",
      },
      french: {
        detail: "L'EFSA ne voit pas de risque d'en manger trop",
        level: "SANS ALERTE",
      },
      name: "is clear only when EFSA cleared every one",
      product: withAdditives(["e330", "none"], ["e300", "none"]),
      tone: "good",
    },
    {
      english: { detail: "No EFSA opinion", level: "UNKNOWN" },
      french: { detail: "Pas d'avis de l'EFSA", level: "SANS AVIS" },
      name: "takes the silence of EFSA for no verdict",
      product: withAdditives(["e322", "unknown"]),
      tone: "neutral",
    },
    {
      english: { detail: "1 with no EFSA opinion", level: "UNKNOWN" },
      french: { detail: "1 sans avis de l'EFSA", level: "SANS AVIS" },
      name: "says how many have no opinion among the cleared ones",
      product: withAdditives(["e330", "none"], ["e322", "unknown"]),
      tone: "neutral",
    },
    {
      english: { detail: "Not checked yet", level: "UNCHECKED" },
      french: { detail: "Pas encore vérifié", level: "NON VÉRIFIÉ" },
      name: "says it is unchecked when no verdict could be read",
      product: withAdditives(["e471", "unread"]),
      tone: "watch",
    },
    {
      english: { detail: "2 unchecked", level: "UNCHECKED" },
      french: { detail: "2 non vérifiés", level: "NON VÉRIFIÉ" },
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
        detail:
          "EFSA sees a risk of eating too much E250, 1 unchecked, 1 with no EFSA opinion",
        level: "WATCH",
      },
      french: {
        detail:
          "L'EFSA voit un risque de manger trop de E250, 1 non vérifié, 1 sans avis de l'EFSA",
        level: "À SURVEILLER",
      },
      name: "still names a flagged additive, and counts the others",
      product: withAdditives(
        ["e250", "high"],
        ["e471", "unread"],
        ["e322", "unknown"]
      ),
      tone: "bad",
    },
  ])("$name", ({ english, french, product, tone }) => {
    expect(additives(product, "en")).toMatchObject({ ...english, tone });
    expect(additives(product, "fr")).toMatchObject({ ...french, tone });
  });
});

const url = (code: string) => `https://efsa.example.test/${code}`;

it("links the opinion on each flagged additive, when it is a web page", () => {
  const { additiveFacts } = withAdditives(
    ["e250", "high"],
    ["e251", "moderate"],
    ["e252", "high"],
    ["e330", "none"]
  );
  const product: Rated = {
    ...PLAIN,
    additiveFacts: Arr.map(additiveFacts, (one) => ({
      ...one,
      sourceUrl: one.code === "e252" ? "javascript:alert(1)" : url(one.code),
    })),
  };

  expect(opinionsOn(product, "en")).toStrictEqual([
    { name: "EFSA opinion on E250", url: url("e250") },
    { name: "EFSA opinion on E251", url: url("e251") },
  ]);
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
    [
      "additives",
      null,
      "SANS ALERTE",
      "L'EFSA ne voit pas de risque d'en manger trop",
      "good",
    ],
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
