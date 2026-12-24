import type { DayMeal } from "@gloups/domain/Day/Meal";
import { newMeal } from "@gloups/domain/Day/Meal";
import type { Food, Portion } from "@gloups/domain/rules/meal";

import { now } from "../sync/journal.ts";

const portion: Portion = {
  alcoholG: 0,
  carbG: 52,
  fatG: 0.5,
  fiberG: 0.6,
  grams: 180,
  kcal: 240,
  proteinG: 5,
  quantity: 180,
  unit: "g",
};

export const food = ({
  portion: said,
  ...rest
}: Partial<Omit<Food, "portion">> & {
  readonly portion?: Partial<Portion>;
} = {}): Food => ({
  alternatives: [],
  confidence: 0.7,
  hidden: false,
  name: "Basmati rice",
  ...rest,
  portion: { ...portion, ...said },
});

export const rice = food({
  alternatives: [
    {
      alcoholG: 0,
      carbG: 45,
      fatG: 1.7,
      fiberG: 3.2,
      kcal: 215,
      name: "Brown rice",
      proteinG: 5,
    },
  ],
});

export const chicken = food({
  confidence: 0.8,
  name: "Grilled chicken",
  portion: {
    carbG: 0,
    fatG: 4.5,
    grams: 120,
    kcal: 198,
    proteinG: 36,
    quantity: 120,
  },
});

/** A food the model was not sure of. */
export const juice = food({
  alternatives: [
    {
      alcoholG: 0,
      carbG: 0,
      fatG: 0,
      fiberG: 0,
      kcal: 0,
      name: "Unsweetened tea",
      proteinG: 0,
    },
  ],
  confidence: 0.35,
  name: "Apple juice",
  portion: { grams: 255, kcal: 125, quantity: 250, unit: "ml" },
});

/** Fat the estimate counted and never saw. */
export const oil = food({
  confidence: 0.9,
  hidden: true,
  name: "Olive oil",
  portion: {
    carbG: 0,
    fatG: 10,
    grams: 10,
    kcal: 90,
    proteinG: 0,
    quantity: 10,
  },
});

export const curry = (
  said: Partial<Parameters<typeof newMeal>[0]> = {}
): DayMeal =>
  newMeal({
    eatenAt: now,
    foods: [rice, chicken],
    id: "m1",
    mealType: "lunch",
    model: "a-model",
    photos: [],
    scale: null,
    source: "text",
    spread: 0.1,
    title: "Chicken curry, basmati rice",
    ...said,
  });
