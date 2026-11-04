import type { ObservationTime } from "@companion/domain/observation-time";

export interface Meal {
  readonly consumedAt: string;
  readonly details: string | null;
  readonly id: string;
  readonly name: string;
  readonly recordedAt: string;
  readonly revision: number;
  readonly source: "manual";
  readonly timeZone: string;
  readonly updatedAt: string;
}

interface MealEntry {
  readonly details: string | null;
  readonly expectedSettingsRevision: number;
  readonly name: string;
  readonly observationTime: ObservationTime;
}

interface MealTarget {
  readonly calendarDate: string;
  readonly expectedMealRevision: number;
  readonly mealId: string;
}

export type MealCommand =
  | (MealEntry & { readonly kind: "create_meal" })
  | (MealEntry &
      Omit<MealTarget, "calendarDate"> & { readonly kind: "edit_meal" })
  | (MealTarget & { readonly kind: "delete_meal" });

export interface MealDay {
  readonly date: string;
  readonly meals: readonly Meal[];
}

export const recordMeal = (
  previous: Meal | null,
  entry: MealEntry,
  id: string,
  now: Date
): Meal => ({
  consumedAt: entry.observationTime.observedAt,
  details: entry.details,
  id,
  name: entry.name,
  recordedAt: previous?.recordedAt ?? now.toISOString(),
  revision: (previous?.revision ?? 0) + 1,
  source: "manual",
  timeZone: entry.observationTime.timeZone,
  updatedAt: now.toISOString(),
});
