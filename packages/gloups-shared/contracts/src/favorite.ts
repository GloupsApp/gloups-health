import * as Schema from 'effect/Schema';
import { text, nonNegative, positive, nonNegativeInt, list, withDefault } from './schema';

/**
 * A line as a favourite stores it: the values for that exact portion. A
 * snapshot, not a reference, so a favourite outlives the meal it came from.
 */
export const favoriteLineSchema = Schema.Struct({
  name: text(1, 80),
  quantity: positive,
  unit: text(1, 24),
  /** The same portion in grams, when something weighed it. */
  grams: withDefault(Schema.NullOr(nonNegative), null),
  hidden: withDefault(Schema.Boolean, false),
  kcal: nonNegativeInt,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: withDefault(nonNegative, 0),
  alcoholG: withDefault(nonNegative, 0),
});

export const favoriteKindSchema = Schema.Literals(['meal', 'food']);

export const favoriteSchema = Schema.Struct({
  id: Schema.String,
  kind: favoriteKindSchema,
  title: Schema.String,
  totalKcal: nonNegativeInt,
  items: list(favoriteLineSchema),
  /** Where it was pinned from, so a screen can show the star already filled. */
  sourceMealId: withDefault(Schema.NullOr(Schema.String), null),
  sourceItemId: withDefault(Schema.NullOr(Schema.String), null),
});

/** What can be added to a meal in one tap: pinned foods, then recent ones. */
export const foodSuggestionSchema = Schema.Struct({
  ...favoriteLineSchema.fields,
  favoriteId: withDefault(Schema.NullOr(Schema.String), null),
});

export type FavoriteLine = typeof favoriteLineSchema.Type;
export type FavoriteKind = typeof favoriteKindSchema.Type;
export type Favorite = typeof favoriteSchema.Type;
export type FoodSuggestion = typeof foodSuggestionSchema.Type;
