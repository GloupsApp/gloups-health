import { describe, expect, it } from "@effect/vitest";
import type { Entry } from "@gloups/client/Outbox";
import { AskEstimate } from "@gloups/domain/Day/AskEstimate.command";
import { type DayState, emptyDay } from "@gloups/domain/Day/Day.state";
import type { Reading } from "@gloups/domain/Day/Reading";

import { plateOf, rereadOf } from "../../src/meals/plate.ts";
import { monday, now } from "../sync/journal.ts";
import { curry, rice } from "./foods.ts";

const words: AskEstimate["aim"] = {
  _tag: "NewMeal",
  evidence: { _tag: "Words", spoken: false, text: "chicken curry" },
};
const correction: AskEstimate["aim"] = { _tag: "Correction", text: "smaller" };

const reading = (said: Partial<Reading> = {}): Reading => ({
  aim: words,
  attempt: 1,
  eatenAt: now,
  failed: null,
  foods: [],
  id: "r1",
  mealId: "m1",
  ...said,
});

const entry = (
  said: Partial<Entry> = {},
  aim: AskEstimate["aim"] = words
): Entry => ({
  at: now,
  commandId: "c1",
  committed: null,
  draft: {
    write: AskEstimate.make({
      aim,
      day: monday,
      eatenAt: now,
      language: "en",
      mealId: "m1",
      readingId: "r1",
    }),
  },
  sent: false,
  tries: 0,
  uploaded: false,
  waitsUntil: null,
  ...said,
});

const seen = ({
  day = {},
  dropped = [],
  entries = [],
  online = true,
}: {
  readonly day?: Partial<DayState>;
  readonly entries?: readonly Entry[];
  readonly dropped?: readonly { entry: Entry; reason: string }[];
  readonly online?: boolean;
}) => ({
  day: { ...emptyDay, ...day },
  mealId: "m1",
  now,
  online,
  outbox: { dropped, entries },
});

const failedBy = (reason: Reading["failed"]) =>
  plateOf(seen({ day: { reading: [reading({ failed: reason })] } }));

describe("a meal asked about", () => {
  it("is read, food by food, then there", () => {
    expect(
      plateOf(seen({ day: { reading: [reading()] }, entries: [entry()] }))
    ).toStrictEqual({
      _tag: "Reading",
      aim: words,
      foods: [],
    });
    expect(
      plateOf(seen({ day: { reading: [reading({ foods: [rice] })] } }))
    ).toMatchObject({ foods: [rice] });
    expect(plateOf(seen({ day: { meals: [curry()] } }))).toStrictEqual({
      _tag: "Meal",
      meal: curry(),
    });
  });

  it("waits for a network, and goes on once there is one", () => {
    expect(plateOf(seen({ entries: [entry()], online: false }))).toMatchObject({
      _tag: "Trouble",
      commandId: "c1",
      kind: "queued",
    });
    // The server has it: it goes on reading, whatever the phone's network does.
    expect(
      plateOf(
        seen({
          day: { reading: [reading()] },
          entries: [entry({ committed: [] })],
          online: false,
        })
      )
    ).toMatchObject({ _tag: "Reading" });
  });

  it("tells a spent allowance from a server that broke", () => {
    expect(
      plateOf(seen({ entries: [entry({ waitsUntil: now + 1 })] }))
    ).toMatchObject({ kind: "tomorrow" });
    // Tomorrow has come: it is on its way, or waits for a network.
    const due = [entry({ waitsUntil: now })];
    expect(plateOf(seen({ entries: due }))).toMatchObject({ _tag: "Reading" });
    expect(plateOf(seen({ entries: due, online: false }))).toMatchObject({
      kind: "queued",
    });
    expect(
      plateOf(seen({ entries: [entry({ tries: 1, waitsUntil: now + 1 })] }))
    ).toMatchObject({ kind: "error" });
    expect(
      plateOf(seen({ dropped: [{ entry: entry(), reason: "NotYours" }] }))
    ).toMatchObject({ aim: words, commandId: null, kind: "error" });
  });

  it("tells each way the model can fail", () => {
    expect(failedBy("no_food")).toMatchObject({
      kind: "nofood",
      readingId: "r1",
    });
    expect(failedBy("unreadable")).toMatchObject({ kind: "unreadable" });
    expect(failedBy("unavailable")).toMatchObject({ kind: "unavailable" });
    expect(failedBy("used_up")).toMatchObject({ kind: "usedUp" });
  });

  it("is unknown when neither the day nor the outbox has it", () => {
    expect(plateOf(seen({}))).toStrictEqual({ _tag: "Absent" });
  });

  it("is not lost behind a correction of it that waits", () => {
    const asked = seen({
      day: { meals: [curry()] },
      entries: [entry({}, correction)],
      online: false,
    });

    expect(plateOf(asked)).toMatchObject({ _tag: "Meal" });
    expect(rereadOf(asked)).toStrictEqual({
      commandId: "c1",
      kind: "whole",
      readingId: null,
      says: "smaller",
      state: "going",
    });
  });
});

describe("a question about a meal that is there", () => {
  it("ends with what is to be let go of", () => {
    const failed = reading({ aim: correction, failed: "no_food", id: "r2" });

    expect(rereadOf(seen({ day: { reading: [failed] } }))).toStrictEqual({
      commandId: null,
      kind: "whole",
      readingId: "r2",
      says: "smaller",
      state: "failed",
    });
    const usedUp = { ...failed, failed: "used_up" as const };
    expect(rereadOf(seen({ day: { reading: [usedUp] } }))).toMatchObject({
      readingId: "r2",
      state: "usedUp",
    });
    const changed = { ...failed, failed: "changed" as const };
    expect(rereadOf(seen({ day: { reading: [changed] } }))).toMatchObject({
      readingId: "r2",
      state: "changed",
    });
    expect(
      rereadOf(seen({ entries: [entry({ waitsUntil: now + 1 }, correction)] }))
    ).toMatchObject({ commandId: "c1", state: "quota" });
    expect(rereadOf(seen({ day: { reading: [reading()] } }))).toBeNull();
  });
});
