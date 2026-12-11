import type { PlannedMeal } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type { PlannedMealId, Slot, SlotContent } from '../domain/planned-meal';

/** Where plans are kept. Run every change inside `withPlanLock`. */
export class PlannedMeals extends Context.Service<
  PlannedMeals,
  {
    list(userId: UserId, from: string, to: string): Effect.Effect<PlannedMeal[]>;
    find(userId: UserId, id: PlannedMealId): Effect.Effect<PlannedMeal | undefined>;
    /** Replaces what the slot held, with the lines not yet bought for it. */
    fillSlot(userId: UserId, slot: Slot, content: SlotContent): Effect.Effect<PlannedMeal>;
    /** Removes uneaten meals and their unbought lines, and batches left without a box. */
    clearUneaten(userId: UserId, from: string, to: string): Effect.Effect<void>;
    /** Answers whether the meal existed. */
    remove(userId: UserId, id: PlannedMealId): Effect.Effect<boolean>;
    /** Answers whether the meal existed. */
    markEaten(userId: UserId, id: PlannedMealId, mealId: string): Effect.Effect<boolean>;
    /** One transaction, alone on this person's plan: a failure undoes all of it. */
    withPlanLock<A, E, R>(userId: UserId, effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R>;
  }
>()('@gloups/server/planning/application/planned-meals/PlannedMeals') {}
