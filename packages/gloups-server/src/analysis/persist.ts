import { mealTypeForHour, totalsFromEstimation, type Estimation, type Meal } from '@mioum/contracts';
import type { MealSource, MealType } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { toDomainMeal } from '../days/mappers';
import { placeInSlot } from '../meals/slot';

export interface PersistInput {
  userId: string;
  eatenAt: Date;
  source: MealSource;
  estimation: Estimation;
  photoKey?: string;
  /** Which model answered; null when the values were declared, not estimated. */
  model?: string | null;
  /** What the phone called this send, so replaying it returns the same meal. */
  requestId?: string;
}

/**
 * A model outside the first choice is less accurate at the same stated
 * confidence, so its range never narrows below this.
 */
const FALLBACK_UNCERTAINTY = 0.25;

export interface PersistResult {
  meal: Meal;
  /** Set when the lines joined the meal still open, so the merge can be undone. */
}

/**
 * The meal this send already made, if it made one. A lost answer is the one
 * failure a phone cannot tell from a refusal, so it sends again.
 */
export async function alreadyLogged(
  prisma: PrismaService,
  userId: string,
  requestId: string | undefined,
): Promise<Meal | null> {
  if (requestId === undefined) return null;
  const meal = await prisma.meal.findFirst({
    where: { userId, requestId },
    include: { items: true, photos: true },
  });
  return meal === null ? null : toDomainMeal(meal);
}

export async function persistEstimation(
  prisma: PrismaService,
  input: PersistInput,
): Promise<PersistResult> {
  const already = await alreadyLogged(prisma, input.userId, input.requestId);
  if (already !== null) return { meal: already };

  const fallback = input.model !== undefined && input.model !== null && input.model.includes('haiku');
  const totals = totalsFromEstimation(
    input.estimation,
    fallback ? FALLBACK_UNCERTAINTY : 0,
  );
  const mealType = input.estimation.notFood
    ? mealTypeForHour(input.eatenAt.getHours())
    : input.estimation.mealType;
  // The moment comes from the food, so the hour has to follow it: a breakfast
  // noted at noon belongs to this morning, beside the one already there.
  const eatenAt = await placeInSlot(prisma, input.userId, mealType, input.eatenAt);

  const lines = input.estimation.items.map((item, position) => ({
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
    alternatives: item.alternatives,
    confidence: item.confidence,
    position,
  }));

  const meal = await prisma.meal.create({
    data: {
      userId: input.userId,
      requestId: input.requestId ?? null,
      eatenAt,
      mealType: mealType.toUpperCase() as MealType,
      source: input.source,
      status: 'ANALYZED',
      title: input.estimation.title,
      photos:
        input.photoKey === undefined
          ? undefined
          : { create: { key: input.photoKey, takenAt: eatenAt, position: 0 } },
      model: input.model ?? null,
      scale: input.estimation.scale === '' ? null : input.estimation.scale,
      totalKcal: totals.totalKcal,
      kcalLow: totals.kcalLow,
      kcalHigh: totals.kcalHigh,
      proteinG: totals.proteinG,
      carbG: totals.carbG,
      fatG: totals.fatG,
      fiberG: totals.fiberG,
      alcoholG: totals.alcoholG,
      items: { create: lines },
    },
    include: { items: true, photos: true },
  });

  // The lines of a photo meal belong to that photo, which is what lets the
  // screen tell the plate from the dessert later.
  const shot = meal.photos.at(0);
  if (shot !== undefined) {
    await prisma.mealItem.updateMany({
      where: { mealId: meal.id },
      data: { photoId: shot.id },
    });
    return {
      meal: toDomainMeal({ ...meal, items: meal.items.map((item) => ({ ...item, photoId: shot.id })) }),
    };
  }

  return { meal: toDomainMeal(meal) };
}
