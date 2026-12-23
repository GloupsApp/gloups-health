import * as Schema from 'effect/Schema';

import { AiCode } from '../Ai/Failure.ts';
import { Appliance } from '../rules/kitchen.ts';
import { Ingredient, PlannedMeal } from '../rules/planned.ts';
import { Recipe, SessionRequest, Slot } from './CookingSession.ts';

/** What the model is asked to write. */
export const Wish = Schema.Union([
  /** Three meals for one moment, to pick from. */
  Schema.TaggedStruct('Ideas', Slot.fields),
  /** A meal for each of these moments, planned as it is written. */
  Schema.TaggedStruct('Week', { slots: Schema.Array(Slot) }),
  /** A cooking session, proposed once it is whole. */
  Schema.TaggedStruct('Batch', SessionRequest.fields),
  /** Another dish in the place of one of a proposal. */
  Schema.TaggedStruct('Dish', { batchId: Schema.String, index: Schema.Int }),
]);
export type Wish = typeof Wish.Type;

/** A meal proposed for a moment. Without limits, as `MealIdea` holds those the model is told of. */
export const Idea = Schema.Struct({
  title: Schema.String,
  why: Schema.String,
  minutes: Schema.Int,
  appliances: Schema.Array(Appliance),
  totalKcal: Schema.Int,
  proteinG: Schema.Finite,
  carbG: Schema.Finite,
  fatG: Schema.Finite,
  fiberG: Schema.Finite,
  ingredients: Schema.Array(Ingredient),
  steps: Schema.Array(Schema.String),
});
export type Idea = typeof Idea.Type;

/** What was written so far. A run holds one kind of them, the one its wish calls for. */
export const Part = Schema.Union([
  Schema.TaggedStruct('Idea', { idea: Idea }),
  /** A meal of the week, on its day already. */
  Schema.TaggedStruct('Meal', { date: Schema.String, plan: PlannedMeal }),
  /** To show while waiting: the session holds the dishes that count. */
  Schema.TaggedStruct('Dish', { recipe: Recipe }),
]);
export type Part = typeof Part.Type;

/** Why nothing came of a run: the model gave no answer, or the proposal it was for is gone. */
export const RunFailure = Schema.Literals([...AiCode.literals, 'batch_not_found']);
export type RunFailure = typeof RunFailure.Type;
