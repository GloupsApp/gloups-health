import { Effect, Schema } from 'effect';

const nonNegative = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));
const title = Schema.NonEmptyString.check(Schema.isMaxLength(80));
const zero = Effect.succeed(0);

export const FavoriteLine = Schema.Struct({
  name: title,
  quantity: Schema.Finite.check(Schema.isGreaterThan(0)),
  unit: Schema.NonEmptyString.check(Schema.isMaxLength(24)),
  grams: Schema.NullOr(nonNegative).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  hidden: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  kcal: Schema.Natural,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: nonNegative.pipe(Schema.withDecodingDefault(zero)),
  alcoholG: nonNegative.pipe(Schema.withDecodingDefault(zero)),
});

export const FavoriteLines = Schema.Array(FavoriteLine);

export const Favorite = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(['meal', 'food']),
  title: Schema.String,
  totalKcal: Schema.Natural,
  items: FavoriteLines,
  sourceMealId: Schema.NullOr(Schema.String),
  sourceItemId: Schema.NullOr(Schema.String),
});

export const FoodSuggestion = FavoriteLine.mapFields((fields) => ({
  ...fields,
  favoriteId: Schema.NullOr(Schema.String),
}));

export const PinFavorite = Schema.Struct({
  mealId: Schema.NonEmptyString,
  itemId: Schema.optional(Schema.NonEmptyString),
});

export const RetouchFavorite = Schema.Struct({
  title: Schema.optional(title),
  items: Schema.optional(FavoriteLines.check(Schema.isMinLength(1), Schema.isMaxLength(20))),
}).check(Schema.makeFilter((patch) => patch.title !== undefined || patch.items !== undefined));

export type Favorite = typeof Favorite.Type;
export type FavoriteLine = typeof FavoriteLine.Type;
export type FoodSuggestion = typeof FoodSuggestion.Type;
export type PinFavorite = typeof PinFavorite.Type;
export type RetouchFavorite = typeof RetouchFavorite.Type;

export type FavoriteSnapshot = Omit<Favorite, 'id'>;
export type FavoriteRevision = Pick<Favorite, 'title' | 'items' | 'totalKcal'>;

export interface FavoriteSourceMeal {
  readonly id: string;
  readonly title: string;
  readonly items: readonly { readonly id: string; readonly line: FavoriteLine }[];
}
