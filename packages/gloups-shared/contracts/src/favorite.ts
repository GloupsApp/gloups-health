import { z } from 'zod';

/**
 * A line as a favourite stores it: the values for that exact portion. A
 * snapshot, not a reference, so a favourite outlives the meal it came from.
 */
export const favoriteLineSchema = z.object({
  name: z.string().min(1).max(80),
  quantity: z.number().positive(),
  unit: z.string().min(1).max(24),
  /** The same portion in grams, when something weighed it. */
  grams: z.number().nonnegative().nullable().default(null),
  hidden: z.boolean().default(false),
  kcal: z.number().int().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  fiberG: z.number().nonnegative().default(0),
  alcoholG: z.number().nonnegative().default(0),
});

export const favoriteKindSchema = z.enum(['meal', 'food']);

export const favoriteSchema = z.object({
  id: z.string(),
  kind: favoriteKindSchema,
  title: z.string(),
  totalKcal: z.number().int().nonnegative(),
  items: z.array(favoriteLineSchema),
  /** Where it was pinned from, so a screen can show the star already filled. */
  sourceMealId: z.string().nullable().default(null),
  sourceItemId: z.string().nullable().default(null),
});

/** What can be added to a meal in one tap: pinned foods, then recent ones. */
export const foodSuggestionSchema = favoriteLineSchema.extend({
  favoriteId: z.string().nullable().default(null),
});

export type FavoriteLine = z.infer<typeof favoriteLineSchema>;
export type FavoriteKind = z.infer<typeof favoriteKindSchema>;
export type Favorite = z.infer<typeof favoriteSchema>;
export type FoodSuggestion = z.infer<typeof foodSuggestionSchema>;
