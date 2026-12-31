import * as Arr from 'effect/Array';
import * as Schema from 'effect/Schema';

import { Id } from '../Day/limits.ts';
import { MealType } from '../rules/meal.ts';
import { Ingredient } from '../rules/planned.ts';

/** The planned meal a line is bought for. It names the dish: another one in its place needs other lines. */
export const PlannedFor = Schema.Struct({ date: Schema.String, mealType: MealType, title: Schema.String });
export type PlannedFor = typeof PlannedFor.Type;

/** A line of the shopping list. Like every shape an event keeps, it sets no limits. */
export const ShoppingItem = Schema.Struct({
  id: Schema.String,
  ...Ingredient.fields,
  checked: Schema.Boolean,
  /** Null for a line typed by hand, or bought for a cooking session. */
  plannedFor: Schema.NullOr(PlannedFor),
  /** The dishes of a cooking session it goes into, in a few words. */
  usedFor: Schema.NullOr(Schema.String),
  /** The cooking session it is bought for. */
  batchId: Schema.NullOr(Schema.String),
  /** The week it was bought for: the meals of one week each add their own lines. */
  weekId: Schema.NullOr(Schema.String),
});
export type ShoppingItem = typeof ShoppingItem.Type;

/** The name of a line. One bought for a meal is named after the command that added it, so it is longer than an id. */
export const ItemId = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(300));

/** A name someone sends for the meals or the session a line is bought for. */
export const Origin = Schema.NullOr(Id);

interface OnList {
  readonly items: readonly ShoppingItem[];
  readonly itemId: string;
}

export function isListed({ itemId, items }: OnList): boolean {
  return Arr.some(items, (item) => item.id === itemId);
}
