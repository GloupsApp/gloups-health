import { Array as Arr, Effect } from 'effect';
import { dual } from 'effect/Function';
import { eq } from 'drizzle-orm';
import * as tables from '../../../db/schema';
import { insertMeal } from '../meal-records';
import { totalsFromEstimation, type Estimation } from '@gloups/contracts';
import type { Database } from '../../../db/database';
import { toDomainMeal } from '../../domain/meal';
import { mealTypeAt } from '../../domain/meal';
import { placeInSlot, zoneOf } from '../meal-slot';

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
 * The meal this send already made, if it made one. A lost answer is the one
 * failure a phone cannot tell from a refusal, so it sends again.
 */
export const alreadyLogged = Effect.fn('alreadyLogged')(function* (
  db: Database['Service'],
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

/**
 * Whether a write failed because a twin send, with the same request id, landed
 * first. The driver wraps the database's error, so its causes are walked.
 */
export function isDuplicateSend(error: unknown): boolean {
  let cause: unknown = error;
  while (typeof cause === 'object' && cause !== null) {
    const reason: unknown = 'reason' in cause ? cause.reason : cause;
    if (typeof reason === 'object' && reason !== null && 'constraint' in reason) {
      if (reason.constraint === 'meal_user_id_request_id_key') return true;
    }
    cause = 'cause' in cause ? cause.cause : undefined;
  }
  return false;
}

/** The meal a twin send made, for a write that lost the race to it. */
const twinOf = (db: Database['Service'], userId: string, requestId: string | null | undefined) =>
  alreadyLogged(db, userId, requestId ?? undefined).pipe(
    Effect.filterOrElse(
      (meal) => meal !== null,
      () => Effect.die(new Error('Twin send left no meal')),
    ),
  );

export const twinMeal: {
  (userId: string, requestId: string | null | undefined): (db: Database['Service']) => ReturnType<typeof twinOf>;
  (db: Database['Service'], userId: string, requestId: string | null | undefined): ReturnType<typeof twinOf>;
} = dual(3, twinOf);

export const persistEstimation = Effect.fn('persistEstimation')(function* (
  db: Database['Service'],
  input: PersistInput,
) {
  const already = yield* alreadyLogged(db, input.userId, input.requestId);
  if (already !== null) return { meal: already, photoStored: false, replayed: true };

  const totals = totalsFromEstimation(input.estimation);
  const mealType = input.estimation.notFood
    ? yield* Effect.map(zoneOf(db, input.userId), (timeZone) => mealTypeAt(input.eatenAt, timeZone))
    : input.estimation.mealType;
  // The moment comes from the food, so the hour has to follow it: a breakfast
  // noted at noon belongs to this morning, beside the one already there.
  const eatenAt = yield* placeInSlot(db, input.userId, mealType, input.eatenAt);

  const lines = Arr.map(input.estimation.items, (item, position) => ({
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
          mealType: mealType as typeof tables.meal.$inferSelect.mealType,
          source: input.source,
          status: 'analyzed',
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
            items: Arr.map(meal.items, (item) => ({ ...item, photoId: shot.id })),
          }),
          photoStored: true,
          replayed: false,
        };
      }

      return { meal: toDomainMeal(meal), photoStored: false, replayed: false };
    }),
  ).pipe(
    // Not the twin's photo: the caller removes the one it uploaded.
    Effect.catchIf(isDuplicateSend, () =>
      Effect.map(twinMeal(db, input.userId, input.requestId), (meal) => ({ meal, photoStored: false, replayed: true })),
    ),
  );
});
