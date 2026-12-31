import * as Str from "effect/String";
import { describe, expect, it } from "vitest";

import { followUps, suggestionsFor } from "../../src/coach/suggestions.ts";

const first = (
  summary: { remainingKcal: number; plannedKcal: number } | null,
  hour: number,
  gone: Partial<{ fasted: ["breakfast"]; skipped: ["breakfast"] }> = {}
) => {
  const [{ label } = { label: "" }] = suggestionsFor({
    hour,
    language: "en",
    skipped: gone.skipped ?? [],
    summary: summary && { ...summary, fasted: gone.fasted ?? [] },
  });

  // Its spaces do not break, which the words here do not show.
  return Str.replaceAll(label, "\u00A0", " ");
};

const plenty = { plannedKcal: 200, remainingKcal: 1450 };
const breakfast =
  "A breakfast that lasts until noon, with 1,250 cal for the day?";
const lunch = "I have 1,250 cal left, what should I eat for lunch?";

describe("what is worth asking", () => {
  it("follows the hour, with what the plans leave", () => {
    expect(first(plenty, 8)).toBe(breakfast);
    expect(first(plenty, 10.5)).toBe(lunch);
    expect(first(plenty, 14.5)).toBe("A snack that lasts until dinner?");
    expect(first(plenty, 17.5)).toBe(
      "I have 1,250 cal left, an idea for tonight?"
    );
  });

  it("offers no breakfast to whoever goes without", () => {
    expect(first(plenty, 8, { skipped: ["breakfast"] })).toBe(lunch);
    expect(first(plenty, 8, { fasted: ["breakfast"] })).toBe(lunch);
  });

  it("speaks of a day that is over, or as good as full", () => {
    expect(first({ plannedKcal: 0, remainingKcal: -1 }, 8)).toBe(
      "I went over today, what does that change for my week?"
    );
    expect(first({ plannedKcal: 100, remainingKcal: 249 }, 8)).toBe(
      "I'm still a bit hungry, what light thing can I have?"
    );
    expect(first({ plannedKcal: 100, remainingKcal: 250 }, 8)).toMatch(/noon/u);
  });

  it("asks only about the longer run while the day is not known", () => {
    expect(first(null, 8)).toBe("Am I on track for my goal?");
  });

  it("goes on with two that were not asked", () => {
    const suggestions = suggestionsFor({
      hour: 8,
      language: "en",
      skipped: [],
      summary: null,
    });
    expect(
      followUps({ asked: ["Am I on track for my goal?"], suggestions })
    ).toStrictEqual([
      { label: "What could I change to make progress?" },
      { draft: "Log ", label: "Log..." },
    ]);
  });
});
