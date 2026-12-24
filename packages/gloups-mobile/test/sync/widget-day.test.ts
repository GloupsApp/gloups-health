import { expect, it } from "@effect/vitest";
import { unknownBody } from "@gloups/domain/Body/Body.state";
import { emptyDay } from "@gloups/domain/Day/Day.state";
import { type DaySummary, daySummary } from "@gloups/domain/rules/day";

import { widgetDay } from "../../src/sync/widget-day.ts";
import { date, now } from "./journal.ts";

const day = (over: Partial<DaySummary>): DaySummary => ({
  ...daySummary({ body: unknownBody, date, day: emptyDay, now }),
  ...over,
});

it.each([
  [
    "a day over the usual, measured, has a bonus",
    { objectiveSource: "measured", movingKcal: 500, usualMovingKcal: 400 },
    { bonus: 100 },
  ],
  [
    "a day under it has none",
    { objectiveSource: "measured", movingKcal: 300, usualMovingKcal: 400 },
    { bonus: 0 },
  ],
  [
    "an estimated day has none",
    { objectiveSource: "estimated", movingKcal: 500, usualMovingKcal: 400 },
    { bonus: 0 },
  ],
  [
    "a usual day the watch knows is shown before any move",
    { usualSource: "watch", activeDoneKcal: 0, usualMovingKcal: 410 },
    { moved: 0, usual: 410 },
  ],
  [
    "one guessed from the profile waits for the first move",
    { usualSource: "profile", activeDoneKcal: 0, usualMovingKcal: 410 },
    { moved: 0, usual: 0 },
  ],
  [
    "and shows then",
    { usualSource: "profile", activeDoneKcal: 226, usualMovingKcal: 410 },
    { moved: 226, usual: 410 },
  ],
  [
    "what is eaten and left is the day's",
    { budgetKcal: 1500, consumedKcal: 1144, remainingKcal: 356 },
    { budget: 1500, date, eaten: 1144, remaining: 356 },
  ],
] as const)("%s", (_, over, expected) => {
  expect(widgetDay({ date, day: day(over) })).toMatchObject(expected);
});
