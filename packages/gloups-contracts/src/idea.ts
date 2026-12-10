import * as Schema from 'effect/Schema';
import { text, nonNegative, nonNegativeInt, positiveInt, list, withDefault } from './schema';
import { plannedIngredientSchema } from './planned';
import { batchSlotSchema } from './batch';
import { applianceSchema } from './kitchen';

/** A meal Gloups proposes for a slot that is still empty. */
export const mealIdeaSchema = Schema.Struct({
  title: text(1),
  /** One line on what makes it good to eat: the sauce, the crunch, the spice. */
  why: text(1),
  minutes: positiveInt,
  /** What it cooks in, from the person's own kitchen. */
  appliances: withDefault(list(applianceSchema), []),
  totalKcal: nonNegativeInt,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: nonNegative,
  ingredients: list(plannedIngredientSchema),
  /** How to cook it, in order, one short sentence a step. */
  steps: withDefault(list(text(1), { max: 8 }), []),
});

export const mealIdeasSchema = Schema.Struct({
  ideas: list(mealIdeaSchema),
});

export type MealIdea = typeof mealIdeaSchema.Type;

/** A week asked for at once: every slot gets its meal in one answer. */
export const weekRequestSchema = Schema.Struct({
  slots: list(batchSlotSchema, { min: 1, max: 21 }),
});

/** What the model writes for a week: one meal per slot, by the slot's index. */
export const weekMealSchema = Schema.Struct({ ...mealIdeaSchema.fields, slot: nonNegativeInt });

export const weekAnswerSchema = Schema.Struct({ meals: list(weekMealSchema) });

export type WeekRequest = typeof weekRequestSchema.Type;
export type WeekMeal = typeof weekMealSchema.Type;
