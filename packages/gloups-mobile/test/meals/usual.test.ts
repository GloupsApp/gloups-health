import { describe, expect, it } from "@effect/vitest";
import type { PinnedFavorite } from "@gloups/domain/Kitchen/Favorites.state";
import * as Arr from "effect/Array";

import { quotaLabel } from "../../src/meals/quota.ts";
import { again, usuals } from "../../src/meals/usual.ts";
import { date, now } from "../sync/journal.ts";
import { curry, food, juice, rice } from "./foods.ts";

const {
  alternatives: _a,
  confidence: _c,
  ...serving
} = food({
  name: "Dark chocolate",
  portion: { grams: null, kcal: 57, quantity: 1, unit: "carreau" },
});

const pinned = (said: Partial<PinnedFavorite> = {}): PinnedFavorite => ({
  id: "f1",
  items: [serving, serving],
  kind: "meal",
  pinnedAt: now,
  sourceItemId: null,
  sourceMealId: null,
  title: "Fish fingers, gnocchi",
  uses: 0,
  ...said,
});

const eaten = (id: string, title: string) => ({
  ...curry({ foods: [juice, rice], id, title }),
  date,
});

describe("what someone logs again and again", () => {
  it("puts what is pinned before what is merely repeated, most used first", () => {
    const found = usuals({
      favorites: [
        pinned(),
        pinned({
          id: "f2",
          items: [serving],
          kind: "food",
          title: "Dark chocolate",
          uses: 3,
        }),
      ],
      language: "en",
      meals: [
        eaten("m4", "Hot chocolate"),
        eaten("m3", "Soup"),
        eaten("m2", "Hot chocolate"),
      ],
    });

    expect(
      Arr.map(found, ({ detail, favorite, id, totalKcal }) => [
        id,
        favorite,
        detail,
        totalKcal,
      ])
    ).toStrictEqual([
      ["f2", true, "1 square", 57],
      ["f1", true, "2 foods", 114],
      ["m4", false, "2 times", 365],
    ]);
  });

  it("says a habit once, however it earned its place", () => {
    const title = "Fish fingers, gnocchi";
    const found = usuals({
      favorites: [pinned()],
      language: "en",
      meals: [eaten("m2", title), eaten("m1", "FISH fingers - gnocchi")],
    });

    expect(Arr.map(found, ({ id }) => id)).toStrictEqual(["f1"]);
  });

  it("logs a favourite from its own foods, and counts the use", () => {
    const [one] = usuals({
      favorites: [pinned({ uses: 2 })],
      language: "en",
      meals: [],
    });

    expect(one?.known).toStrictEqual({
      favorite: { id: "f1", uses: 2 },
      items: Arr.replicate({ ...serving, alternatives: [], confidence: 1 }, 2),
      source: "manual",
      spread: 0,
      title: "Fish fingers, gnocchi",
    });
  });

  it("repeats a meal with its doubts, and without the names of its lines", () => {
    expect(again(eaten("m2", "Hot chocolate"))).toStrictEqual({
      favorite: null,
      items: [juice, rice],
      source: "text",
      spread: 0.1,
      title: "Hot chocolate",
    });
  });
});

describe("the analyses left", () => {
  it("are told in words, and not at all to someone who pays", () => {
    expect(
      Arr.map([null, 0, 1, 2], (remaining) => quotaLabel({ remaining }, "en"))
    ).toStrictEqual([
      null,
      "No analyses left today, back tomorrow morning",
      "1 analysis left today",
      "2 analyses left today",
    ]);
  });
});
