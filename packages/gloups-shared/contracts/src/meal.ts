import * as Schema from 'effect/Schema';
import { text, nonNegative, positive, nonNegativeInt, between, positiveUpTo, list, withDefault, coercedDate } from './schema';

export const mealTypeSchema = Schema.Literals(['breakfast', 'lunch', 'dinner', 'snack']);
export const mealSourceSchema = Schema.Literals(['photo', 'voice', 'text', 'barcode', 'manual']);
export const mealStatusSchema = Schema.Literals(['pending', 'analyzed', 'failed']);

/**
 * What a food might be instead, when a photo cannot settle it. Carries its own
 * values for the same quantity, so swapping never needs the model again.
 */
export const itemAlternativeSchema = Schema.Struct({
  name: text(1, 80),
  kcal: nonNegativeInt,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: nonNegative,
  /** Without it, swapping a beer for an iced tea leaves the ethanol on the line. */
  alcoholG: withDefault(nonNegative, 0),
});

/**
 * Below this, the model did not know what a food was, only that something was
 * there. Such a line counts at its estimate, like any other, and is flagged
 * until the person settles it: leaving it out made every day read lighter than
 * it was eaten.
 */
export const COUNTED_CONFIDENCE = 0.5;

/** A photo of the meal, with the hour it was taken. */
export const mealPhotoSchema = Schema.Struct({
  id: Schema.String,
  takenAt: coercedDate,
});

export const mealItemSchema = Schema.Struct({
  id: Schema.String,
  name: text(1),
  quantity: positive,
  unit: text(1),
  /** The same portion in grams, null when nothing weighed it. */
  grams: withDefault(Schema.NullOr(nonNegative), null),
  /** Fat, oil or butter assumed from the cooking rather than seen. */
  hidden: withDefault(Schema.Boolean, false),
  kcal: nonNegativeInt,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: withDefault(nonNegative, 0),
  /** Ethanol, the fourth thing that carries calories and no macro explains. */
  alcoholG: withDefault(nonNegative, 0),
  alternatives: withDefault(list(itemAlternativeSchema), []),
  confidence: between(0, 1),
  /** The photo it was read from; null when it came from words. */
  photoId: withDefault(Schema.NullOr(Schema.String), null),
});

export const mealSchema = Schema.Struct({
  id: Schema.String,
  eatenAt: coercedDate,
  mealType: mealTypeSchema,
  source: mealSourceSchema,
  status: mealStatusSchema,
  title: Schema.String,
  /** Set when the meal was logged from a photo; fetched through the API. */
  hasPhoto: withDefault(Schema.Boolean, false),
  /** Every photo of the occasion, oldest first. */
  photos: withDefault(list(mealPhotoSchema), []),
  totalKcal: nonNegativeInt,
  kcalLow: nonNegativeInt,
  kcalHigh: nonNegativeInt,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: withDefault(nonNegative, 0),
  alcoholG: withDefault(nonNegative, 0),
  /** Null when nothing was estimated: a barcode carries declared values. */
  model: withDefault(Schema.NullOr(Schema.String), null),
  /** What a photo's portions were judged against, so it can be argued with. */
  scale: withDefault(Schema.NullOr(Schema.String), null),
  /** Where that reference has been taken since, 1 while it stands unchallenged. */
  scaleFactor: withDefault(positive, 1),
  /** How much of it was eaten, 1 until told otherwise. */
  eatenShare: withDefault(positiveUpTo(1), 1),
  items: list(mealItemSchema),
});

export type MealType = typeof mealTypeSchema.Type;
export type MealSource = typeof mealSourceSchema.Type;
export type MealStatus = typeof mealStatusSchema.Type;
export type ItemAlternative = typeof itemAlternativeSchema.Type;
export const scaleSizes = { smaller: 0.72, asIs: 1, larger: 1.42 } as const;
export type ScaleSize = keyof typeof scaleSizes;

/** What was left on the plate, as what was eaten. */
export const eatenShares = { all: 1, quarterLeft: 0.75, halfLeft: 0.5, mostLeft: 0.25 } as const;
export type EatenShare = keyof typeof eatenShares;

export type MealItem = typeof mealItemSchema.Type;
export type Meal = typeof mealSchema.Type;

/** The meal type Gloups assumes before the user changes it. */
export function mealTypeForHour(hour: number): MealType {
  if (hour < 11) return 'breakfast';
  if (hour < 15) return 'lunch';
  if (hour < 18) return 'snack';
  return 'dinner';
}
