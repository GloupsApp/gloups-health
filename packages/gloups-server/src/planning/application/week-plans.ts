import type { AccountGone, QuotaExhausted } from '../../shared/domain/refusals';
import type { PlannedMeal, WeekMeal, WeekRequest } from '@gloups/contracts';
import { Array as Arr, Context, DateTime, Effect, Layer, pipe } from 'effect';
import type { QuotaState } from '../../shared/domain/quota';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import { WeekFull, WeekNotWritten } from '../domain/errors';
import { PlannedMealId, slotContent } from '../domain/planned-meal';
import { linesToBuy } from '../domain/shopping';
import { ceilingKcal, MIN_KCAL, slotTarget } from '../domain/slot-target';
import { CoachAllowance } from './coach-allowance';
import { CookingContext } from './cooking-context';
import { PlannedMeals } from './planned-meals';
import { ShoppingItems } from './shopping-items';
import { WeekWriter } from './week-writer';

export type WeekEvent =
  | { type: 'started' }
  | { type: 'meal'; meal: PlannedMeal }
  | { type: 'done'; quota: QuotaState };

export class WeekPlans extends Context.Service<
  WeekPlans,
  {
    /**
     * Every slot asked for gets a meal sized for its part of its day, in one
     * question. Each meal is planned as soon as it is written, its ingredients
     * go on the list, and it is handed over: a stream cut halfway keeps what came.
     */
    plan(
      userId: UserId,
      request: WeekRequest,
      language: Language,
      emit: (event: WeekEvent) => Effect.Effect<void>,
    ): Effect.Effect<void, AccountGone | QuotaExhausted | WeekFull | WeekNotWritten>;
  }
>()('@gloups/server/planning/application/week-plans/WeekPlans') {
  static readonly layer = Layer.effect(
    WeekPlans,
    Effect.gen(function* () {
      const allowance = yield* CoachAllowance;
      const cooking = yield* CookingContext;
      const items = yield* ShoppingItems;
      const plans = yield* PlannedMeals;
      const writer = yield* WeekWriter;

      const plan = Effect.fn('WeekPlans.plan')(function* (
        userId: UserId,
        request: WeekRequest,
        language: Language,
        emit: (event: WeekEvent) => Effect.Effect<void>,
      ) {
        const now = yield* DateTime.nowAsDate;
        const unique = [
          ...new Map(Arr.map(request.slots, (slot) => [`${slot.date}:${slot.mealType}`, slot] as const)).values(),
        ];
        const dates = [...new Set(Arr.map(unique, (slot) => slot.date))];
        const [brief, waiting] = yield* Effect.all(
          [cooking.readDays(userId, dates, now), items.waiting(userId)],
          { concurrency: 'unbounded' },
        );

        const slots = pipe(
          unique,
          Arr.map((slot) => ({
            ...slot,
            target: slotTarget(brief.summaries[dates.indexOf(slot.date)], {
              ...slot,
              now,
              timeZone: brief.timeZone,
              skipped: brief.skipped,
              planning: pipe(
                unique,
                Arr.filter((one) => one.date === slot.date),
                Arr.map((one) => one.mealType),
              ),
            }),
          })),
          Arr.filter((slot) => slot.target.kcal >= MIN_KCAL),
        );
        if (slots.length === 0) return yield* WeekFull.make({});

        const quota = yield* allowance.consume(userId, now);
        yield* emit({ type: 'started' });

        const done = new Set<number>();

        const save = Effect.fnUntraced(function* (meal: WeekMeal) {
          const slot = slots[meal.slot];
          if (slot === undefined || done.has(meal.slot)) return;
          if (meal.totalKcal > ceilingKcal(slot.target)) return;
          done.add(meal.slot);

          const planned = yield* plans.withPlanLock(
            userId,
            Effect.gen(function* () {
              const saved = yield* plans.fillSlot(
                userId,
                { date: slot.date, mealType: slot.mealType },
                slotContent({
                  date: slot.date,
                  mealType: slot.mealType,
                  title: meal.title,
                  totalKcal: meal.totalKcal,
                  proteinG: meal.proteinG,
                  carbG: meal.carbG,
                  fatG: meal.fatG,
                  fiberG: meal.fiberG,
                  minutes: meal.minutes,
                  ingredients: meal.ingredients,
                  description: meal.why,
                  steps: meal.steps,
                }),
              );
              // Lines already waiting from before are not bought twice; the week's own
              // lines all go on, and the list adds up the quantities of a shared one.
              const lines = linesToBuy(
                Arr.map(meal.ingredients, ({ name, quantity, alternative }) => ({ name, quantity, alternative })),
                waiting,
                brief.kitchen.pantry,
              );
              if (lines.length > 0) {
                yield* items.addPlannedLines(userId, PlannedMealId.make(saved.id), lines);
              }
              return saved;
            }),
          );
          yield* emit({ type: 'meal', meal: planned });
        });

        const meals = yield* writer
          .write({ userId, slots, kitchen: brief.kitchen, recentTitles: brief.recentTitles, language }, save)
          .pipe(
            // Any way the model fails gives the question back, a defect included.
            Effect.onError(() => (quota.limit === null ? Effect.void : allowance.release(userId, now))),
          );

        if (done.size === 0) {
          if (meals === null) {
            yield* Effect.logError('Model returned no parseable week');
            if (quota.limit !== null) yield* allowance.release(userId, now);
            return yield* WeekNotWritten.make({});
          }
          yield* Effect.forEach(meals, save, { concurrency: 1, discard: true });
        }

        yield* emit({ type: 'done', quota });
      });

      return WeekPlans.of({ plan });
    }),
  );
}
