import { summarizeNutrition } from "@companion/domain/meal-nutrition";
import type {
  MealNutrition,
  MealNutritionSummary,
} from "@companion/domain/meal-nutrition";
import type { ObservationTime } from "@companion/domain/observation-time";

export interface Meal {
  readonly consumedAt: string;
  readonly details: string | null;
  readonly id: string;
  readonly name: string;
  readonly nutrition?: MealNutrition;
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
  readonly nutrition?: MealNutrition | null;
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
  readonly nutrition?: MealNutritionSummary;
}

export const summarizeMeals = (
  date: string,
  meals: readonly Meal[]
): MealDay =>
  meals.length === 0
    ? { date, meals }
    : { date, meals, nutrition: summarizeNutrition(meals) };

export const recordMeal = (
  previous: Meal | null,
  entry: MealEntry,
  id: string,
  now: Date
): Meal => {
  const nutrition =
    entry.nutrition === undefined ? previous?.nutrition : entry.nutrition;

  const meal: Meal = {
    consumedAt: entry.observationTime.observedAt,
    details: entry.details,
    id,
    name: entry.name,
    recordedAt: previous?.recordedAt ?? now.toISOString(),
    revision: (previous?.revision ?? 0) + 1,
    source: "manual",
    timeZone: entry.observationTime.timeZone,
    updatedAt: now.toISOString(),
  };

  return nutrition ? { ...meal, nutrition } : meal;
};
