import type { HealthDay } from "@companion/domain/apple-health-movement";
import {
  dailyWindow,
  projectRecordedDay,
} from "@companion/domain/daily-context";
import type {
  DailyWindow,
  ReadableDailyInputs,
} from "@companion/domain/daily-context";

export type HistoryPeriod = 7 | 14;

export interface HistorySelection extends HealthDay {
  readonly period: HistoryPeriod;
}

export type HistoryInputs =
  | { readonly kind: "storage_required" }
  | {
      readonly kind: "readable";
      readonly days: readonly {
        readonly window: DailyWindow;
        readonly inputs: ReadableDailyInputs;
      }[];
    };

export const historyWindows = (
  { date, period, timeZone }: HistorySelection,
  appleHealthEnabled: boolean
) => {
  const lastDay = Temporal.PlainDate.from(date);

  return Array.from({ length: period }, (_, offset) =>
    dailyWindow(
      {
        date: lastDay.subtract({ days: offset }).toString(),
        timeZone,
      },
      appleHealthEnabled
    )
  );
};

const summarizeHealth = (
  health: Awaited<ReturnType<typeof projectRecordedDay>>["health"]
) => {
  if (health.state === "unavailable") {
    return health;
  }

  const {
    sleep,
    movement: { steps },
  } = health;

  return {
    asleepSeconds: {
      conflicting: sleep.conflicting,
      coverage: sleep.coverage,
      freshness: sleep.freshness.state,
      value: sleep.night?.asleepSeconds ?? null,
    },
    state: "available" as const,
    steps: {
      conflicting: steps.evidence.some(({ conflict }) => conflict),
      coverage: steps.coverage,
      freshness: steps.freshness.state,
      value: steps.value,
    },
  };
};

export const projectHistory = async (
  selection: HistorySelection,
  inputs: HistoryInputs,
  now: Date
) => {
  if (inputs.kind === "storage_required") {
    return { ...selection, state: "storage_required" as const };
  }

  const days = await Promise.all(
    inputs.days.map(async ({ window, inputs: day }) => {
      const { checkIn, date, health, mealDay, revision } =
        await projectRecordedDay(day, window, now);

      return {
        checkIn:
          checkIn.state === "recorded"
            ? { energy: checkIn.checkIn.energy, mood: checkIn.checkIn.mood }
            : null,
        date,
        health: summarizeHealth(health),
        mealCount: mealDay.meals.length,
        revision,
      };
    })
  );

  return { ...selection, days, state: "ready" as const };
};

export type DailyHistory = Awaited<ReturnType<typeof projectHistory>>;
