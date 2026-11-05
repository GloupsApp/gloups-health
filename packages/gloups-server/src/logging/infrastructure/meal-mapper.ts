import type { meal, mealItem, mealPhoto } from '../../db/schema';
import {
  itemAlternativeSchema,
  type ItemAlternative,
  type Meal,
  type MealSource,
  type MealStatus,
  type MealType,
} from '@mioum/contracts';

type MealWithItems = typeof meal.$inferSelect & {
  items: (typeof mealItem.$inferSelect)[];
  photos?: (typeof mealPhoto.$inferSelect)[];
};

export function toDomainMeal(meal: MealWithItems): Meal {
  return {
    id: meal.id,
    eatenAt: meal.eatenAt,
    mealType: meal.mealType.toLowerCase() as MealType,
    source: meal.source.toLowerCase() as MealSource,
    status: meal.status.toLowerCase() as MealStatus,
    title: meal.title,
    hasPhoto: (meal.photos ?? []).length > 0,
    photos: (meal.photos ?? [])
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((photo) => ({ id: photo.id, takenAt: photo.takenAt })),
    totalKcal: meal.totalKcal,
    kcalLow: meal.kcalLow,
    kcalHigh: meal.kcalHigh,
    proteinG: meal.proteinG,
    carbG: meal.carbG,
    fatG: meal.fatG,
    fiberG: meal.fiberG,
    alcoholG: meal.alcoholG,
    model: meal.model,
    scale: meal.scale,
    scaleFactor: meal.scaleFactor,
    eatenShare: meal.eatenShare,
    items: meal.items
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((item) => ({
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        grams: item.grams,
        hidden: item.hidden,
        kcal: item.kcal,
        proteinG: item.proteinG,
        carbG: item.carbG,
        fatG: item.fatG,
        fiberG: item.fiberG,
        alcoholG: item.alcoholG,
        alternatives: readAlternatives(item.alternatives),
        confidence: item.confidence,
        photoId: item.photoId,
      })),
  };
}

/** Written by an older analysis, or by a schema since changed: treat as none. */
export function readAlternatives(value: unknown): ItemAlternative[] {
  const parsed = itemAlternativeSchema.array().safeParse(value);
  return parsed.success ? parsed.data : [];
}
