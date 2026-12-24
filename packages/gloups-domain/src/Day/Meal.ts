import * as Arr from 'effect/Array';
import * as Equal from 'effect/Equal';
import { dual } from 'effect/Function';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import { personOf } from '../owned.ts';
import { Alternative, Food, Line, Meal, MealType, Portion } from '../rules/meal.ts';
import { lineOn } from './figures.ts';

/*
 * What a day keeps of a meal, in its events and its state. Like the shapes in
 * `rules/`, these set no limits: `limits.ts` holds those of the commands.
 */

/** A food before any of it was scaled: every figure shown is worked out from here. */
export const Unscaled = Schema.Struct({ portion: Portion, alternatives: Schema.Array(Alternative) });
export type Unscaled = typeof Unscaled.Type;

/**
 * A food on a meal, as it counts. `unscaled` is what it was before its meal was
 * told of another reference or of something left on the plate, and null while
 * neither was said.
 */
export const DayLine = Schema.Struct({ ...Line.fields, unscaled: Schema.NullOr(Unscaled) });
export type DayLine = typeof DayLine.Type;

export const DayMeal = Schema.Struct({
  ...Meal.fields,
  // The way back divides by both.
  scaleFactor: Schema.Finite.check(Schema.isGreaterThan(0)),
  eatenShare: Schema.Finite.check(Schema.isGreaterThan(0)),
  /** Never empty: a meal keeps a line, and every command is proved to leave it one. */
  items: Schema.Array(DayLine).check(Schema.isMinLength(1)),
  /** The number of the next line: a name is never given twice, even once its line is gone. */
  nextLine: Schema.Int,
});
export type DayMeal = typeof DayMeal.Type;

/** What a correction writes anew, as it was when the model was asked. */
export const Plate = Schema.Struct({
  title: Schema.String,
  mealType: MealType,
  items: Schema.Array(DayLine),
});
export type Plate = typeof Plate.Type;

export function plateOf({ items, mealType, title }: DayMeal): Plate {
  return { title, mealType, items };
}

/**
 * Whether nobody touched the meal since the model was asked to put this right.
 * Its answer takes the place of the whole plate: over a food added or taken off
 * meanwhile, it would undo that without a word.
 */
export function isStill({ meal, read }: { readonly meal: DayMeal; readonly read: Plate }): boolean {
  return Equal.equals(plateOf(meal), read);
}

/** What a food was before the person put it right: what the next estimates learn from. */
export const Said = Schema.Struct({
  name: Schema.String,
  confidence: Schema.Finite,
  portion: Portion,
});
export type Said = typeof Said.Type;

export function saidOf({ confidence, name, portion }: Food): Said {
  return { name, confidence, portion };
}

/** The name of a line, which the phone works out as the server does. */
export const lineId: {
  (place: number): (mealId: string) => string;
  (mealId: string, place: number): string;
} = dual(2, (mealId: string, place: number): string => `${mealId}.${place}`);

/**
 * Whether these photos were taken for this meal, by this person. A key is
 * `<person>/<meal>/<position>.jpg`, and removing a meal removes its photos: a
 * key of anything else would remove someone else's.
 */
export function arePhotosOf(input: {
  readonly keys: readonly string[];
  readonly day: string;
  readonly mealId: string;
}): boolean {
  return Arr.every(input.keys, Str.startsWith(`${personOf(input.day)}/${input.mealId}/`));
}

type Lines = {
  readonly meal: Pick<DayMeal, 'id' | 'nextLine' | 'scaleFactor' | 'eatenShare'>;
  readonly foods: readonly Food[];
};

/** Foods as the next lines of a meal, each figure as it counts now. */
export function linesOf({ foods, meal }: Lines): DayLine[] {
  return Arr.map(foods, (food, place) => lineOn({ ...food, id: lineId(meal.id, meal.nextLine + place) }, meal));
}

/** The number of the line after them. */
export function lineAfter({ foods, meal }: Lines): number {
  return meal.nextLine + foods.length;
}

/** A meal nobody has touched yet: nothing was rescaled, and nothing left on the plate. */
export function newMeal(
  said: Omit<Meal, 'items' | 'scaleFactor' | 'eatenShare'> & { readonly foods: readonly Food[] },
): DayMeal {
  const { foods, ...plate } = said;
  const meal = { ...plate, scaleFactor: 1, eatenShare: 1, nextLine: 0 };
  return { ...meal, items: linesOf({ meal, foods }), nextLine: lineAfter({ meal, foods }) };
}

interface Named {
  readonly meal: Pick<DayMeal, 'items'>;
  readonly itemIds: readonly string[];
}

export function isNamed({ itemId, itemIds }: { readonly itemId: string; readonly itemIds: readonly string[] }): boolean {
  return Arr.contains(itemIds, itemId);
}

/** The lines of a meal that were named, in its order. */
export function namedLines({ itemIds, meal }: Named): DayLine[] {
  return Arr.filter(meal.items, (line) => isNamed({ itemId: line.id, itemIds }));
}

/** The first of them, which gives its name to the meal they make. */
export function titleOf(named: Named): string {
  return Option.match(Arr.head(namedLines(named)), { onNone: () => '', onSome: (line) => line.name });
}
