import { z } from 'zod';

export const mealTypeSchema = z.enum(['breakfast', 'lunch', 'dinner', 'snack']);
export const mealSourceSchema = z.enum(['photo', 'voice', 'text', 'barcode', 'manual']);
export const mealStatusSchema = z.enum(['pending', 'analyzed', 'failed']);

/**
 * What a food might be instead, when a photo cannot settle it. Carries its own
 * values for the same quantity, so swapping never needs the model again.
 */
export const itemAlternativeSchema = z.object({
  name: z.string().min(1).max(80),
  kcal: z.number().int().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  fiberG: z.number().nonnegative(),
  /** Without it, swapping a beer for an iced tea leaves the ethanol on the line. */
  alcoholG: z.number().nonnegative().default(0),
});

/**
 * Below this, the model did not know what a food was, only that something was
 * there. Such a line counts at its estimate, like any other, and is flagged
 * until the person settles it: leaving it out made every day read lighter than
 * it was eaten.
 */
export const COUNTED_CONFIDENCE = 0.5;

/** A photo of the meal, with the hour it was taken. */
export const mealPhotoSchema = z.object({
  id: z.string(),
  takenAt: z.coerce.date(),
});

export const mealItemSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  quantity: z.number().positive(),
  unit: z.string().min(1),
  /** The same portion in grams, null when nothing weighed it. */
  grams: z.number().nonnegative().nullable().default(null),
  /** Fat, oil or butter assumed from the cooking rather than seen. */
  hidden: z.boolean().default(false),
  kcal: z.number().int().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  fiberG: z.number().nonnegative().default(0),
  /** Ethanol, the fourth thing that carries calories and no macro explains. */
  alcoholG: z.number().nonnegative().default(0),
  alternatives: z.array(itemAlternativeSchema).default([]),
  confidence: z.number().min(0).max(1),
  /** The photo it was read from; null when it came from words. */
  photoId: z.string().nullable().default(null),
});

export const mealSchema = z.object({
  id: z.string(),
  eatenAt: z.coerce.date(),
  mealType: mealTypeSchema,
  source: mealSourceSchema,
  status: mealStatusSchema,
  title: z.string(),
  /** Set when the meal was logged from a photo; fetched through the API. */
  hasPhoto: z.boolean().default(false),
  /** Every photo of the occasion, oldest first. */
  photos: z.array(mealPhotoSchema).default([]),
  totalKcal: z.number().int().nonnegative(),
  kcalLow: z.number().int().nonnegative(),
  kcalHigh: z.number().int().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  fiberG: z.number().nonnegative().default(0),
  alcoholG: z.number().nonnegative().default(0),
  /** Null when nothing was estimated: a barcode carries declared values. */
  model: z.string().nullable().default(null),
  /** What a photo's portions were judged against, so it can be argued with. */
  scale: z.string().nullable().default(null),
  /** Where that reference has been taken since, 1 while it stands unchallenged. */
  scaleFactor: z.number().positive().default(1),
  /** How much of it was eaten, 1 until told otherwise. */
  eatenShare: z.number().positive().max(1).default(1),
  items: z.array(mealItemSchema),
});

export type MealType = z.infer<typeof mealTypeSchema>;
export type MealSource = z.infer<typeof mealSourceSchema>;
export type MealStatus = z.infer<typeof mealStatusSchema>;
export type ItemAlternative = z.infer<typeof itemAlternativeSchema>;
export const scaleSizes = { smaller: 0.72, asIs: 1, larger: 1.42 } as const;
export type ScaleSize = keyof typeof scaleSizes;

/** What was left on the plate, as what was eaten. */
export const eatenShares = { all: 1, quarterLeft: 0.75, halfLeft: 0.5, mostLeft: 0.25 } as const;
export type EatenShare = keyof typeof eatenShares;

export type MealItem = z.infer<typeof mealItemSchema>;
export type Meal = z.infer<typeof mealSchema>;

/** The meal type Gloups assumes before the user changes it. */
export function mealTypeForHour(hour: number): MealType {
  if (hour < 11) return 'breakfast';
  if (hour < 15) return 'lunch';
  if (hour < 18) return 'snack';
  return 'dinner';
}
