import * as Schema from 'effect/Schema';

import { Instant } from '../rules/calendar.ts';
import { Food, type MealSource } from '../rules/meal.ts';

/** What a depth sensor measured at the plate, when the phone has one. */
export const Depth = Schema.Struct({ distanceCm: Schema.Finite, frameWidthCm: Schema.Finite });
export type Depth = typeof Depth.Type;

/** What a new meal is read from. */
export const Evidence = Schema.Union([
  Schema.TaggedStruct('Words', { text: Schema.String, spoken: Schema.Boolean }),
  Schema.TaggedStruct('Photo', {
    /** Where the photo is kept: it was sent before the meal was asked for. */
    key: Schema.String,
    note: Schema.NullOr(Schema.String),
    depth: Schema.NullOr(Depth),
  }),
]);
export type Evidence = typeof Evidence.Type;

/** What the model is asked for. Only a new meal can come from a photo. */
export const Aim = Schema.Union([
  Schema.TaggedStruct('NewMeal', { evidence: Evidence }),
  Schema.TaggedStruct('MoreFoods', { text: Schema.String }),
  Schema.TaggedStruct('Correction', { text: Schema.String }),
]);
export type Aim = typeof Aim.Type;

/**
 * Why nothing came of a reading: no food in it, an answer nobody could use, no
 * answer, whether the model was away, busy or silent, the free answers of the
 * day used up, or a meal changed by hand while the model was putting it right.
 */
export const ReadingFailure = Schema.Literals(['no_food', 'unreadable', 'unavailable', 'used_up', 'changed']);
export type ReadingFailure = typeof ReadingFailure.Type;

/** What the model is reading, or could not read. It leaves the day once its answer is in. */
export const Reading = Schema.Struct({
  id: Schema.String,
  /** The meal it will be, or the one it was asked for. */
  mealId: Schema.String,
  aim: Aim,
  eatenAt: Instant,
  /** The run that may write: 0 until the first begins. What an earlier one still sends is ignored. */
  attempt: Schema.Int,
  /** The foods recognised so far, to show while waiting. The answer has the last word. */
  foods: Schema.Array(Food),
  /** Null while it is being read. */
  failed: Schema.NullOr(ReadingFailure),
});
export type Reading = typeof Reading.Type;

/**
 * The run an analysis is set aside for, and given back to. The phone names a
 * reading, so its day is part of the name: used again on another day, it is
 * another run, which costs its own.
 */
export function runOf({ day, readingId }: { readonly day: string; readonly readingId: string }): string {
  return `${day}/${readingId}`;
}

/** How the person told of it. */
export function sourceOf(aim: Aim): MealSource {
  if (aim._tag !== 'NewMeal') return 'text';
  if (aim.evidence._tag === 'Photo') return 'photo';
  return aim.evidence.spoken ? 'voice' : 'text';
}

/** The photos that came with it, which become the meal's. */
export function photosOf(aim: Aim): string[] {
  return aim._tag === 'NewMeal' && aim.evidence._tag === 'Photo' ? [aim.evidence.key] : [];
}
