import { describe, expect, it } from "@effect/vitest";
import type { ShoppingItem } from "@gloups/domain/Kitchen/ShoppingItem";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";

import {
  aboutLine,
  aislesOf,
  mergeLines,
  sharedText,
} from "../../src/shopping/lines.ts";
import golden from "./shared-text.golden.json" with { type: "json" };

const today = "2026-12-21";

const item = (
  name: string,
  quantity: string | null,
  said: Partial<ShoppingItem> = {}
): ShoppingItem => ({
  alternative: null,
  batchId: null,
  checked: false,
  id: `${name}-${quantity}`,
  name,
  plannedFor: null,
  quantity,
  usedFor: null,
  weekId: null,
  ...said,
});

const merged = (items: readonly ShoppingItem[], language: Language = "fr") =>
  mergeLines({ items, language, today });

const quantities = (
  items: readonly ShoppingItem[],
  language: Language = "fr"
) => Arr.map(merged(items, language), ({ quantity }) => quantity);

describe("the lines of a list", () => {
  it("adds up the same thing bought for several dishes", () => {
    expect(
      merged([
        item("Oignons", "2", { usedFor: "Chili" }),
        item("oignon", "1", {
          plannedFor: { date: today, mealType: "dinner", title: "Curry" },
        }),
      ])
    ).toMatchObject([
      {
        ids: ["Oignons-2", "oignon-1"],
        quantity: "3",
        tonight: true,
        usedFor: "Chili, Curry",
      },
    ]);
  });

  it.each([
    [["300 g", "0,8 kg"], "1,1 kg"],
    [["2", "400 g"], "2 + 400 g"],
    [["2 filets", "1 filet"], "3 filets"],
    [["50 cl", "1 l"], "1,5 l"],
  ])("reads %j as %s", (said, sum) => {
    expect(
      quantities(Arr.map(said, (quantity) => item("Riz", quantity)))
    ).toStrictEqual([sum]);
  });

  it("is ticked only when every item behind it is", () => {
    expect(
      merged([item("Lait", "1 l", { checked: true }), item("Lait", "50 cl")])
    ).toMatchObject([{ checked: false, quantity: "50 cl" }]);
  });

  it("meets an English plural and its singular", () => {
    expect(
      quantities([item("Tomatoes", "2"), item("tomato", "1")], "en")
    ).toStrictEqual(["3"]);
    expect(
      merged([item("Peaches", null), item("Peach", null)], "en")
    ).toHaveLength(1);
    expect(
      merged([item("Strawberries", null), item("Strawberry", null)], "en")
    ).toHaveLength(1);
  });

  it("still meets a French plural and its singular", () => {
    expect(merged([item("Pêches", null), item("pêche", null)])).toHaveLength(1);
    expect(merged([item("Mâche", null), item("Mâches", null)])).toHaveLength(1);
  });

  it.each([
    [["300 grams", "200 g"], "500 g"],
    [["500 grams", "1 kilo"], "1.5 kg"],
    [["1 liter", "1 litre"], "2 l"],
    [["2 fillets", "1 fillet"], "3 fillets"],
    [["2 large onions", "1 large onion"], "3 large onions"],
  ])("reads the units written out, %j", (said, sum) => {
    expect(
      quantities(
        Arr.map(said, (quantity) => item("Rice", quantity)),
        "en"
      )
    ).toStrictEqual([sum]);
  });

  it("says what a line is for and what else to take", () => {
    expect(
      aboutLine({ alternative: "tofu", language: "en", usedFor: "Chili" })
    ).toBe("for Chili · otherwise: tofu");
    expect(
      aboutLine({ alternative: null, language: "en", usedFor: null })
    ).toBe("");
  });
});

// Lists drawn at random, with what the last React build made of them.
describe("the list as the build before had it", () => {
  it.each(Arr.map(golden, (list, at) => [at, list] as const))(
    "is the same, line by line and once shared (%i)",
    (_, { items, language, lines, text }) => {
      const reader = language === "fr" ? "fr" : "en";
      const aisles = aislesOf({
        items: Arr.map(items, ({ tonight, ...said }) =>
          item(said.name, said.quantity, {
            ...said,
            plannedFor: tonight
              ? { date: today, mealType: "dinner", title: said.usedFor ?? "" }
              : null,
          })
        ),
        language: reader,
        today,
      });

      expect(
        Arr.flatMap(aisles, (one) =>
          Arr.map(one.lines, ({ key: _key, ...line }) => ({
            ...line,
            aisle: one.aisle,
          }))
        )
      ).toStrictEqual(lines);
      expect(sharedText({ aisles, language: reader })).toBe(text);
    }
  );
});
