import * as Schema from 'effect/Schema';

import { Appliance } from '../rules/kitchen.ts';
import { IngredientAnswer } from './IngredientAnswer.ts';
import { list, nonNegative, nonNegativeInt, positiveInt, text, withDefault } from './limits.ts';

/** A meal written for a slot that is still empty. */
export const MealIdea = Schema.Struct({
  title: text(1),
  /** One line on what makes it good to eat: the sauce, the crunch, the spice. */
  why: text(1),
  minutes: positiveInt,
  /** What it cooks in, from the person's own kitchen. */
  appliances: Appliance.pipe(list, withDefault([])),
  totalKcal: nonNegativeInt,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: nonNegative,
  ingredients: list(IngredientAnswer),
  /** How to cook it, in order, one short sentence a step. */
  steps: withDefault(list(text(1), { max: 8 }), []),
});
export type MealIdea = typeof MealIdea.Type;

export const MealIdeas = Schema.Struct({ ideas: list(MealIdea) });

/** What the model writes for a week: one meal per slot, named by the slot's place in the brief, from 0. */
export const WeekMeal = Schema.Struct({ ...MealIdea.fields, slot: nonNegativeInt });
export type WeekMeal = typeof WeekMeal.Type;

export const WeekAnswer = Schema.Struct({ meals: list(WeekMeal) });
