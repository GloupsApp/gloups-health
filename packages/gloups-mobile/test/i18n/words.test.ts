import { expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Predicate from "effect/Predicate";
import * as Rec from "effect/Record";

import { t } from "../../src/i18n/index.ts";
import { en } from "../../src/i18n/locales/en/index.ts";
import { fr } from "../../src/i18n/locales/fr/index.ts";

interface Words {
  readonly [key: string]: string | Words;
}

const all = (words: Words): readonly string[] =>
  Arr.flatMap(Rec.values(words), (word) =>
    Predicate.isString(word) ? [word] : all(word)
  );

it("speaks the language it is asked for", () => {
  expect([t("en", "common.close"), t("fr", "common.close")]).toStrictEqual([
    "Close",
    "Fermer",
  ]);
});

it("puts a value in as it is, without escaping it", () => {
  expect(t("en", "home.dates.arrival.from", { date: "R&D's <day>" })).toBe(
    "from R&D's <day> on"
  );
});

it("counts as each language does: nothing is plural in English only", () => {
  const counted = Arr.map(["en", "fr"] as const, (language) =>
    Arr.map([0, 1, 2], (count) =>
      t(language, "planning.cuisine.groceries.toGet", { count })
    )
  );

  expect(counted).toStrictEqual([
    ["0 items to get", "1 item to get", "2 items to get"],
    ["0 article à prendre", "1 article à prendre", "2 articles à prendre"],
  ]);
});

it("takes a decimal below two as singular in French only", () => {
  const counted = Arr.map(["en", "fr"] as const, (language) =>
    Arr.map([0.4, 1.2, 2.1], (count) =>
      t(language, "details.nutrient.grams", { count })
    )
  );

  expect(counted).toStrictEqual([
    ["grams", "grams", "grams"],
    ["gramme", "gramme", "grammes"],
  ]);
});

// Apple refuses a message of ours that says so before the system asks.
it("tells nobody to allow anything, on a button or before a question", () => {
  const words = [...all(en), ...all(fr)];

  expect(
    Arr.filter(words, (word) =>
      /^(?:allow|authori[sz]e|permit|grant|autorise|permet|accorde)/iu.test(
        word
      )
    )
  ).toStrictEqual([]);
});
