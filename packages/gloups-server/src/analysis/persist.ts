import { Effect } from 'effect';
import { eq } from 'drizzle-orm';
import * as tables from '../db/schema';
import { insertMeal } from '../logging/infrastructure/meal-records';
import { mealTypeForHour, totalsFromEstimation, type Estimation } from '@mioum/contracts';
import type { Database } from '../db/database';
import { toDomainMeal } from '../logging/infrastructure/meal-mapper';
import { placeInSlot } from '../logging/infrastructure/meal-slot';

export interface PersistInput {
  userId: string;
  eatenAt: Date;
  source: typeof tables.meal.$inferSelect.source;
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

/**
 * The meal this send already made, if it made one. A lost answer is the one
 * failure a phone cannot tell from a refusal, so it sends again.
 */
export const alreadyLogged = Effect.fn('alreadyLogged')(function* (
  db: Database,
  userId: string,
  requestId: string | undefined,
) {
  if (requestId === undefined) return null;
  const meal = yield* db.query.meal.findFirst({
    where: { userId, requestId },
    with: { items: true, photos: true },
  });
  return meal === undefined ? null : toDomainMeal(meal);
});

export const persistEstimation = Effect.fn('persistEstimation')(function* (
  db: Database,
  input: PersistInput,
) {
  const already = yield* alreadyLogged(db, input.userId, input.requestId);
  if (already !== null) return { meal: already, photoStored: false };

  const fallback = input.model !== undefined && input.model !== null && input.model.includes('haiku');
  const totals = totalsFromEstimation(input.estimation, fallback ? FALLBACK_UNCERTAINTY : 0);
  const mealType = input.estimation.notFood
    ? mealTypeForHour(input.eatenAt.getHours())
    : input.estimation.mealType;
  // The moment comes from the food, so the hour has to follow it: a breakfast
  // noted at noon belongs to this morning, beside the one already there.
  const eatenAt = yield* placeInSlot(db, input.userId, mealType, input.eatenAt);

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

  return yield* db.transaction((tx) =>
    Effect.gen(function* () {
      const meal = yield* insertMeal(
        tx,
        {
          userId: input.userId,
          requestId: input.requestId ?? null,
          eatenAt,
          mealType: mealType.toUpperCase() as typeof tables.meal.$inferSelect.mealType,
          source: input.source,
          status: 'ANALYZED',
          title: input.estimation.title,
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
        },
        lines,
        input.photoKey === undefined
          ? undefined
          : { key: input.photoKey, takenAt: eatenAt, position: 0 },
      );

      // The lines of a photo meal belong to that photo, which is what lets the
      // screen tell the plate from the dessert later.
      const shot = meal.photos.at(0);
      if (shot !== undefined) {
        yield* tx
          .update(tables.mealItem)
          .set({ photoId: shot.id })
          .where(eq(tables.mealItem.mealId, meal.id))
          .returning();
        return {
          meal: toDomainMeal({
            ...meal,
            items: meal.items.map((item) => ({ ...item, photoId: shot.id })),
          }),
          photoStored: true,
        };
      }

      return { meal: toDomainMeal(meal), photoStored: false };
    }),
  );
});
