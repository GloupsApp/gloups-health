import { describe, expect, it } from "@effect/vitest";
import type { Entry } from "@gloups/client/Outbox";
import { type DayId, dayOf } from "@gloups/domain/Day/Day.id";
import { newMeal } from "@gloups/domain/Day/Meal";
import { MoveMeal } from "@gloups/domain/Day/MoveMeal.command";
import { RemoveMeal } from "@gloups/domain/Day/RemoveMeal.command";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { dayLabel, journalOf, touchedSince } from "../../src/days/past.ts";
import { logged, rice, sam } from "../sync/journal.ts";
import { at, date, timeZone } from "./fixtures.ts";

const label = (day: string, language: Language = "fr") =>
  dayLabel({
    date: day,
    language,
    time: { date, now: at(12), zone: timeZone },
  });

it("names the last two days, and dates the ones before", () => {
  expect(label("2026-12-21")).toBe("Aujourd'hui");
  expect(label("2026-12-20")).toBe("Hier");
  expect(label("2026-12-05")).toBe("Samedi 5 décembre");
  expect(label("2026-12-05", "en")).toBe("Saturday, December 5");
});

const sunday = dayOf(sam, "2026-12-20");
const saturday = dayOf(sam, "2026-12-19");

const entry = (
  draft: Entry["draft"],
  committed: Entry["committed"] = null
): Entry => ({
  at: at(12),
  commandId: "c",
  committed,
  draft,
  sent: false,
  tries: 0,
  uploaded: false,
  waitsUntil: null,
});

/** The journal the server found: a meal called by its day, and one more. */
const history = (more: "Available" | "End" = "End") =>
  AsyncResult.success({
    items: Arr.map(["2026-12-20", "2026-12-18"], (one) => ({
      date: one,
      fasted: [],
      hunger: null,
      meals: Arr.map(["a", "b"], (id) => ({
        carbG: 0,
        eatenAt: at(12),
        fatG: 0,
        fiberG: 0,
        foods: [],
        id: `${one} ${id}`,
        mealType: "lunch" as const,
        photos: [],
        proteinG: 0,
        source: "manual" as const,
        title: "Rice",
        totalKcal: 100,
        unsure: false,
      })),
    })),
    more: { _tag: more },
    pages: [],
  });

/** Days followed on their own, none of which anybody could read. */
const unread = (...days: readonly DayId[]) =>
  Object.assign(
    Arr.map(days, (day) => ({
      args: { day },
      patched: false,
      result: AsyncResult.initial(true),
    })),
    { get: () => Option.none() }
  );

const outbox = (entries: readonly Entry[]) =>
  AsyncResult.success({ dropped: [], entries, unread: [], unwanted: [] });

const listed = (options: Parameters<typeof journalOf>[0]) =>
  Arr.map(journalOf(options).days, ({ date: one, meals, totalKcal }) => [
    one,
    totalKcal,
    ...Arr.map(meals, ({ id }) => id),
  ]);

describe("the journal, over what waits on this phone", () => {
  it("counts a meal once whose answer was lost", () => {
    const write = logged({
      day: sunday,
      eatenAt: at(12),
      mealId: "2026-12-20 a",
    });

    expect(
      listed({
        entries: [entry({ write })],
        history: history(),
        sheets: unread(sunday),
      })[0]
    ).toStrictEqual(["2026-12-20", 230, "2026-12-20 a", "2026-12-20 b"]);
  });

  it("leaves out what was taken off a day, and the day once it is empty", () => {
    const meal = newMeal({
      eatenAt: at(12),
      foods: [rice],
      id: "2026-12-20 b",
      mealType: "lunch",
      model: null,
      photos: [],
      scale: null,
      source: "manual",
      spread: 0,
      title: "Rice",
    });
    const entries = [
      entry({
        write: RemoveMeal.make({ day: sunday, mealId: "2026-12-20 a" }),
      }),
      entry({
        meal,
        write: MoveMeal.make({
          eatenAt: at(12),
          from: sunday,
          mealId: "2026-12-20 b",
          mealType: "lunch",
          to: saturday,
        }),
      }),
    ];

    expect(
      listed({
        entries,
        history: history(),
        sheets: unread(sunday, saturday),
      })
    ).toStrictEqual([
      ["2026-12-19", 130, "2026-12-20 b"],
      ["2026-12-18", 200, "2026-12-18 a", "2026-12-18 b"],
    ]);
  });

  it("keeps a day older than those found for when they come", () => {
    const old = dayOf(sam, "2026-12-01");
    const options = {
      entries: [entry({ write: logged({ day: old, mealId: "old" }) })],
      sheets: unread(old),
    };

    expect(listed({ ...options, history: history("Available") })).toHaveLength(
      2
    );
    expect(listed({ ...options, history: history("End") })).toHaveLength(3);
  });

  it("follows the days it wrote to for as long as the page is there", () => {
    const touched = touchedSince({
      outbox: outbox([entry({ write: logged({ day: sunday, mealId: "a" }) })]),
      touched: [saturday],
    });

    expect(touched).toStrictEqual([saturday, sunday]);
    expect(touchedSince({ outbox: outbox([]), touched })).toStrictEqual(
      touched
    );
  });
});
