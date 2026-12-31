import * as Schema from 'effect/Schema';

import { Appliance } from '../rules/kitchen.ts';
import { IngredientAnswer } from './IngredientAnswer.ts';
import { list, nonNegative, nonNegativeInt, positiveInt, text, withDefault } from './limits.ts';

/** A `BatchRecipe` as the model writes it: `rules/batch` says what each field means. */
export const RecipeAnswer = Schema.Struct({
  title: text(1),
  why: withDefault(Schema.String, ''),
  mealType: Schema.Literals(['lunch', 'dinner', 'snack']).pipe(Schema.NullOr, withDefault(null)),
  portions: positiveInt,
  totalKcal: nonNegativeInt,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: nonNegative,
  appliances: list(Appliance),
  freezes: Schema.Boolean,
  reheat: text(1),
  finish: Schema.NullOr(Schema.String),
});

/** A whole `BatchPlan`, or, for a dish being swapped, a plan of that dish alone. */
export const BatchAnswer = Schema.Struct({
  recipes: list(RecipeAnswer),
  steps: list(
    Schema.Struct({
      text: text(1),
      minutes: positiveInt,
      appliance: Schema.NullOr(Appliance),
      passive: Schema.Boolean,
      recipe: Schema.NullOr(nonNegativeInt),
    }),
  ),
  shopping: list(Schema.Struct({ ...IngredientAnswer.fields, recipes: nonNegativeInt.pipe(list, withDefault([])) })),
});
