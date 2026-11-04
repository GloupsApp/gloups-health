import { Effect, Schema, Struct } from "effect";

export const FavoriteId = Schema.NonEmptyString.pipe(
  Schema.brand("FavoriteId")
);

export const MealId = Schema.NonEmptyString.pipe(Schema.brand("MealId"));

export const MealItemId = Schema.NonEmptyString.pipe(
  Schema.brand("MealItemId")
);

export const FavoriteKind = Schema.Literals(["meal", "food"]);

const nonNegative = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));
const title = Schema.NonEmptyString.check(Schema.isMaxLength(80));
const zero = Effect.succeed(0);

export const FavoriteLine = Schema.Struct({
  alcoholG: nonNegative.pipe(Schema.withDecodingDefault(zero)),
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: nonNegative.pipe(Schema.withDecodingDefault(zero)),
  grams: Schema.NullOr(nonNegative).pipe(
    Schema.withDecodingDefault(Effect.succeed(null))
  ),
  hidden: Schema.Boolean.pipe(
    Schema.withDecodingDefault(Effect.succeed(false))
  ),
  kcal: Schema.Natural,
  name: title,
  proteinG: nonNegative,
  quantity: Schema.Finite.check(Schema.isGreaterThan(0)),
  unit: Schema.NonEmptyString.check(Schema.isMaxLength(24)),
});

export const FavoriteLines = Schema.Array(FavoriteLine);

export const Favorite = Schema.Struct({
  id: FavoriteId,
  items: FavoriteLines,
  kind: FavoriteKind,
  sourceItemId: Schema.NullOr(MealItemId),
  sourceMealId: Schema.NullOr(MealId),
  title: Schema.String,
  totalKcal: Schema.Natural,
});

export const FoodSuggestion = FavoriteLine.mapFields((fields) => ({
  ...fields,
  favoriteId: Schema.NullOr(FavoriteId),
}));

export const PinFavorite = Schema.Struct({
  itemId: Schema.optional(MealItemId),
  mealId: MealId,
});

export const RetouchFavorite = Schema.Struct({
  items: Schema.optional(
    FavoriteLines.check(Schema.isMinLength(1), Schema.isMaxLength(20))
  ),
  title: Schema.optional(title),
}).check(
  Schema.makeFilter(
    (patch) => patch.title !== undefined || patch.items !== undefined
  )
);

export type Favorite = typeof Favorite.Type;

export type FavoriteLine = typeof FavoriteLine.Type;

export type FoodSuggestion = typeof FoodSuggestion.Type;

export type PinFavorite = typeof PinFavorite.Type;

export type RetouchFavorite = typeof RetouchFavorite.Type;

export const FavoriteSnapshot = Favorite.mapFields(Struct.omit(["id"]));

export const FavoriteRevision = Favorite.mapFields(
  Struct.pick(["title", "items", "totalKcal"])
);

export type FavoriteId = typeof FavoriteId.Type;

export type MealId = typeof MealId.Type;

export type MealItemId = typeof MealItemId.Type;

export type FavoriteSnapshot = typeof FavoriteSnapshot.Type;

export type FavoriteRevision = typeof FavoriteRevision.Type;

export const FavoriteSourceMeal = Schema.Struct({
  id: MealId,
  items: Schema.Array(Schema.Struct({ id: MealItemId, line: FavoriteLine })),
  title: Schema.String,
});

export type FavoriteSourceMeal = typeof FavoriteSourceMeal.Type;
