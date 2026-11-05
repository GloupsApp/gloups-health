import type { Meal, PlannedMeal, PlannedMealInput } from '@gloups/contracts';
import { Clock, Context, Effect, Layer } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import { PlannedMealNotFound, SourceMealNotFound } from '../domain/errors';
import {
  inputFromMeal,
  mealFromPlan,
  slotContent,
  type PlannedMealId,
  type Slot,
} from '../domain/planned-meal';
import { MealJournal } from './meal-journal';
import { PlannedMeals } from './planned-meals';

export class Planning extends Context.Service<
  Planning,
  {
    list(userId: UserId, from: string, to: string): Effect.Effect<PlannedMeal[]>;
    /** One meal per slot: planning a second dinner replaces the first. */
    plan(userId: UserId, input: PlannedMealInput): Effect.Effect<PlannedMeal>;
    planFromMeal(
      userId: UserId,
      input: Slot & { readonly mealId: string },
    ): Effect.Effect<PlannedMeal, SourceMealNotFound>;
    /** The week back to empty: only what has been eaten stays. */
    clear(userId: UserId, from: string, to: string): Effect.Effect<void>;
    remove(userId: UserId, id: PlannedMealId): Effect.Effect<void, PlannedMealNotFound>;
    /** Eating a plan twice answers the same meal instead of logging another. */
    eaten(userId: UserId, id: PlannedMealId): Effect.Effect<Meal, PlannedMealNotFound>;
  }
>()('gloups/planning/Planning') {
  static readonly layer = Layer.effect(
    Planning,
    Effect.gen(function* () {
      const plans = yield* PlannedMeals;
      const journal = yield* MealJournal;

      const list = Effect.fn('Planning.list')(function* (userId: UserId, from: string, to: string) {
        return yield* plans.list(userId, from, to);
      });

      const plan = Effect.fn('Planning.plan')(function* (userId: UserId, input: PlannedMealInput) {
        const slot = { date: input.date, mealType: input.mealType };
        return yield* plans.withPlanLock(userId, plans.fillSlot(userId, slot, slotContent(input)));
      });

      const planFromMeal = Effect.fn('Planning.planFromMeal')(function* (
        userId: UserId,
        input: Slot & { readonly mealId: string },
      ) {
        const meal = yield* journal.findSource(userId, input.mealId);
        if (meal === undefined) return yield* new SourceMealNotFound();
        return yield* plan(userId, inputFromMeal({ date: input.date, mealType: input.mealType }, meal));
      });

      const clear = Effect.fn('Planning.clear')(function* (userId: UserId, from: string, to: string) {
        yield* plans.withPlanLock(userId, plans.clearUneaten(userId, from, to));
      });

      const remove = Effect.fn('Planning.remove')(function* (userId: UserId, id: PlannedMealId) {
        const removed = yield* plans.withPlanLock(userId, plans.remove(userId, id));
        if (!removed) return yield* new PlannedMealNotFound();
      });

      const eaten = Effect.fn('Planning.eaten')(function* (userId: UserId, id: PlannedMealId) {
        const now = new Date(yield* Clock.currentTimeMillis);
        return yield* plans.withPlanLock(
          userId,
          Effect.gen(function* () {
            const planned = yield* plans.find(userId, id);
            if (planned === undefined) return yield* new PlannedMealNotFound();

            if (planned.doneMealId !== null) {
              const existing = yield* journal.find(userId, planned.doneMealId);
              if (existing !== undefined) return existing;
            }

            const meal = yield* journal.record(userId, mealFromPlan(planned), now);
            const marked = yield* plans.markEaten(userId, id, meal.id);
            if (!marked) return yield* new PlannedMealNotFound();
            return meal;
          }),
        );
      });

      return Planning.of({ list, plan, planFromMeal, clear, remove, eaten });
    }),
  );
}
