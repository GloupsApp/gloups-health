import { z } from "zod";

export const portionUnitSchema = z.enum(["serving", "g", "ml"]);

const portionAmount = z.number().min(0.001).max(100_000);
const nutrientAmount = z.number().nonnegative().max(100_000).nullable();

const portion = z.strictObject({
  amount: portionAmount,
  unit: portionUnitSchema,
});

const values = z.strictObject({
  carbohydrateGrams: nutrientAmount,
  energyKcal: nutrientAmount,
  fatGrams: nutrientAmount,
  proteinGrams: nutrientAmount,
});

export const mealNutritionSchema = z.discriminatedUnion("basis", [
  z.strictObject({
    basis: z.literal("whole_meal"),
    portion: portion.nullable(),
    values,
  }),
  z.strictObject({
    basis: z.literal("per_portion"),
    labelAmount: portionAmount,
    portion,
    values,
  }),
]);

const quantity = z.number().nonnegative().nullable();

const computedValues = z.strictObject({
  carbohydrateGrams: quantity,
  energyKcal: quantity,
  fatGrams: quantity,
  proteinGrams: quantity,
});

const total = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("missing"), value: z.null() }),
  z.strictObject({
    state: z.literal("partial"),
    value: z.number().nonnegative(),
  }),
  z.strictObject({
    state: z.literal("complete"),
    value: z.number().nonnegative(),
  }),
]);

export const mealNutritionSummarySchema = z.strictObject({
  contributions: z.array(
    z.strictObject({ mealId: z.uuid(), values: computedValues })
  ),
  totals: z.strictObject({
    carbohydrateGrams: total,
    energyKcal: total,
    fatGrams: total,
    proteinGrams: total,
  }),
});

export type MealNutrition = z.infer<typeof mealNutritionSchema>;

export type MealNutritionSummary = z.infer<typeof mealNutritionSummarySchema>;
