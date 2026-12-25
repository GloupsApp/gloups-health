import * as Arr from 'effect/Array';
import * as Schema from 'effect/Schema';

import { Instant } from '../rules/calendar.ts';
import { Appliance } from '../rules/kitchen.ts';
import { MealType } from '../rules/meal.ts';
import { Ingredient } from '../rules/planned.ts';

/*
 * The shapes `rules/batch` works with, as events keep them. `src/Ai` holds the
 * same ones with the limits the model is told of, which may change: these may
 * not, so they set none.
 */

/** A moment of a day to fill. */
export const Slot = Schema.Struct({ date: Schema.String, mealType: MealType });
export type Slot = typeof Slot.Type;

export const Recipe = Schema.Struct({
  title: Schema.String,
  why: Schema.String,
  mealType: Schema.NullOr(Schema.Literals(['lunch', 'dinner', 'snack'])),
  portions: Schema.Int,
  totalKcal: Schema.Int,
  proteinG: Schema.Finite,
  carbG: Schema.Finite,
  fatG: Schema.Finite,
  fiberG: Schema.Finite,
  appliances: Schema.Array(Appliance),
  freezes: Schema.Boolean,
  reheat: Schema.String,
  finish: Schema.NullOr(Schema.String),
});

/** The dishes, how to cook them side by side, and what to buy: `BatchPlan` of `rules/batch`. */
export const Dishes = Schema.Struct({
  recipes: Schema.Array(Recipe),
  steps: Schema.Array(
    Schema.Struct({
      text: Schema.String,
      minutes: Schema.Int,
      appliance: Schema.NullOr(Appliance),
      passive: Schema.Boolean,
      recipe: Schema.NullOr(Schema.Int),
    }),
  ),
  shopping: Schema.Array(Schema.Struct({ ...Ingredient.fields, recipes: Schema.Array(Schema.Int) })),
});

/** What a session is asked for. */
export const SessionRequest = Schema.Struct({
  cookDate: Schema.String,
  /** The moments its boxes are for, each once. */
  slots: Schema.Array(Slot),
  /** Everyone it cooks for: only the person's own boxes are planned. */
  people: Schema.Int,
  /** Boxes filled raw or half done, and cooked in the box on the day. */
  inBox: Schema.Boolean,
});
export type SessionRequest = typeof SessionRequest.Type;

/** A cooking session: what was asked for, the dishes, and the boxes they are dealt into. */
export const CookingSession = Schema.Struct({
  id: Schema.String,
  /** The run that wrote it last: one delivered again finds its answer here, and does not pay for another. */
  writtenBy: Schema.String,
  ...SessionRequest.fields,
  /** How long it may last, all steps included. */
  minutes: Schema.Int,
  ...Dishes.fields,
  boxes: Schema.Array(
    Schema.Struct({ ...Slot.fields, recipe: Schema.Int, storage: Schema.Literals(['fridge', 'freezer']) }),
  ),
});
export type CookingSession = typeof CookingSession.Type;

/** The days its boxes are for, each once. */
export function datesOf({ boxes }: Pick<CookingSession, 'boxes'>): string[] {
  return Arr.dedupe(Arr.map(boxes, (box) => box.date));
}

/** A session nobody said yes to yet. */
export const DraftSession = Schema.Struct({ ...CookingSession.fields, draftedAt: Instant });
export type DraftSession = typeof DraftSession.Type;
