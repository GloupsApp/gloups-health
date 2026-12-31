// A road of readings, and what the domain makes of it.
import { unknownBody } from "@gloups/domain/Body/Body.state";
import type { BodyFacts } from "@gloups/domain/rules/body";
import { DAY_MS } from "@gloups/domain/rules/calendar";
import type { Profile } from "@gloups/domain/rules/profile";
import type { Progress } from "@gloups/domain/rules/progress";
import { progressReport } from "@gloups/domain/rules/progress-report";
import * as Arr from "effect/Array";
import * as Str from "effect/String";

/** A Monday, 11 in the morning UTC. */
export const now = Date.UTC(2026, 11, 21, 11);

export const profile: Profile = {
  activityLevel: "light",
  birthYear: 1990,
  expecting: false,
  goal: "lose",
  heightCm: 168,
  rateKgPerWeek: 0.25,
  sex: "female",
  skippedMoments: [],
  targetWeightKg: 70,
  timeZone: "Europe/Paris",
  weightKg: 75,
};

/** A reading each morning for `days` days, the last one today. */
export const readings = ({
  days,
  kg = 75,
  perWeek = -0.5,
}: {
  readonly days: number;
  readonly kg?: number;
  readonly perWeek?: number;
}) =>
  Arr.makeBy(days, (index) => ({
    at: now - (days - 1 - index) * DAY_MS,
    kg: kg + (perWeek * index) / 7,
  }));

/** The progress of someone who began `days` days ago. */
export const reportOf = ({
  days,
  ...over
}: Partial<BodyFacts> & { readonly days: number }): Progress =>
  progressReport({
    body: {
      ...unknownBody,
      profile,
      startedAt: now - (days - 1) * DAY_MS,
      weighIns: readings({ days }),
      ...over,
    },
    days: [],
    now,
    portionFixes: [],
  });

/** Words with ordinary spaces, to compare them with what is typed here. */
export const plain = Str.replaceAll("\u00A0", " ");
