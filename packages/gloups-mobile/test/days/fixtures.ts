// Days made by hand, all on the clock of UTC.
import type { Reading } from "@gloups/domain/Day/Reading";
import type { PastDayMeal } from "@gloups/domain/Journal/Habits.state";
import type { DaySummary } from "@gloups/domain/rules/day";
import type { MealType, MealView } from "@gloups/domain/rules/meal";
import { type PlannedMeal, planOf } from "@gloups/domain/rules/planned";
import * as Str from "effect/String";

export const date = "2026-12-21";
export const timeZone = "UTC";
/** That day at this hour. */
export const at = (hour: number): number => Date.UTC(2026, 11, 21, hour);

/** A day past the usual movement: 80 of the 2,420 calories are earned. */
export const summary: DaySummary = {
  activeDoneKcal: 320,
  activeKcal: 320,
  adjustKcal: 0,
  adjustment: null,
  alcoholG: 0,
  asksHunger: false,
  baseBudgetKcal: 2100,
  budgetKcal: 2420,
  carb: { consumedG: 126, targetG: 230 },
  consumedKcal: 1150,
  deltaKcal: -550,
  fasted: [],
  fat: { consumedG: 42, targetG: 70 },
  fiber: { consumedG: 11, targetG: 30 },
  hunger: null,
  meals: [],
  movingKcal: 320,
  objectiveSource: "measured",
  pendingCount: 0,
  planned: [],
  plannedKcal: 0,
  protein: { consumedG: 68, targetG: 130 },
  recentActivity: [],
  remainingKcal: 1270,
  restingKcal: 2100,
  steps: 8000,
  untilRaiseKcal: 0,
  usualMovingKcal: 240,
  usualSource: "watch",
};

export const meal = ({
  hour,
  ...said
}: { readonly hour: number } & Pick<MealView, "mealType"> &
  Partial<MealView>): MealView => ({
  alcoholG: 0,
  carbG: 50,
  eatenAt: at(hour),
  eatenShare: 1,
  fatG: 10,
  fiberG: 5,
  hasPhoto: false,
  id: `${said.mealType}-${hour}`,
  items: [],
  kcalHigh: 450,
  kcalLow: 350,
  model: null,
  photos: [],
  proteinG: 20,
  scale: null,
  scaleFactor: 1,
  source: "text",
  title: "Repas",
  totalKcal: 400,
  ...said,
});

export const planned = (
  said: Pick<PlannedMeal, "mealType"> & Partial<PlannedMeal>
): PlannedMeal => ({
  ...planOf({ title: "Lentilles", totalKcal: 500 }),
  ...said,
});

/** A meal of a past day, as the habits keep it. */
export const past = ({
  day,
  mealType,
  title = "Porridge",
}: {
  readonly day: number;
  readonly mealType: MealType;
  readonly title?: string;
}): PastDayMeal => ({
  date: `2026-12-${day}`,
  eatenAt: Date.UTC(2026, 11, day, 8),
  eatenShare: 1,
  id: `${mealType}-${day}`,
  items: [
    {
      alternatives: [],
      confidence: 1,
      hidden: false,
      id: `${mealType}-${day}.0`,
      name: "Oats",
      portion: {
        alcoholG: 0,
        carbG: 40,
        fatG: 5,
        fiberG: 6,
        grams: 60,
        kcal: 230,
        proteinG: 8,
        quantity: 60,
        unit: "g",
      },
      unscaled: null,
    },
  ],
  mealType,
  model: null,
  nextLine: 1,
  photos: [],
  scale: null,
  scaleFactor: 1,
  source: "text",
  spread: 0,
  title,
});

export const reading = ({
  hour,
  ...said
}: { readonly hour: number } & Partial<Reading>): Reading => ({
  aim: {
    _tag: "NewMeal",
    evidence: { _tag: "Words", spoken: false, text: "a bowl of rice" },
  },
  attempt: 1,
  eatenAt: at(hour),
  failed: null,
  foods: [],
  id: `r-${hour}`,
  mealId: `m-${hour}`,
  ...said,
});

/** Words with plain spaces, for a test to read. */
export const plain = (words: string | null): string | undefined =>
  words === null ? undefined : Str.replaceAll(words, /[\u00A0\u202F]/gu, " ");
