import type { ShoppingInput, ShoppingItem } from '@gloups/contracts';
import { Context, Effect, Layer } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import { PlannedMealNotFound, ShoppingItemNotFound } from '../domain/errors';
import type { PlannedMealId } from '../domain/planned-meal';
import { linesToBuy, type ShoppingItemId } from '../domain/shopping';
import { Pantry } from './pantry';
import { PlannedMeals } from './planned-meals';
import { ShoppingItems } from './shopping-items';

export class Shopping extends Context.Service<
  Shopping,
  {
    list(userId: UserId): Effect.Effect<ShoppingItem[]>;
    add(userId: UserId, input: ShoppingInput): Effect.Effect<ShoppingItem>;
    addFromPlanned(userId: UserId, id: PlannedMealId): Effect.Effect<ShoppingItem[], PlannedMealNotFound>;
    check(
      userId: UserId,
      id: ShoppingItemId,
      checked: boolean,
    ): Effect.Effect<ShoppingItem, ShoppingItemNotFound>;
    remove(userId: UserId, id: ShoppingItemId): Effect.Effect<void, ShoppingItemNotFound>;
    /** Emptying the list is the person's gesture, never a timer's. */
    clear(userId: UserId, onlyChecked: boolean): Effect.Effect<void>;
  }
>()('@gloups/server/planning/application/shopping') {
  static readonly layer = Layer.effect(
    Shopping,
    Effect.gen(function* () {
      const items = yield* ShoppingItems;
      const plans = yield* PlannedMeals;
      const pantry = yield* Pantry;

      const list = Effect.fn('Shopping.list')(function* (userId: UserId) {
        return yield* items.list(userId);
      });

      const add = Effect.fn('Shopping.add')(function* (userId: UserId, input: ShoppingInput) {
        return yield* items.add(userId, input);
      });

      const addFromPlanned = Effect.fn('Shopping.addFromPlanned')(function* (
        userId: UserId,
        id: PlannedMealId,
      ) {
        return yield* plans.withPlanLock(
          userId,
          Effect.gen(function* () {
            const lines = yield* items.plannedLines(userId, id);
            if (lines === undefined) return yield* PlannedMealNotFound.make({});

            const waiting = yield* items.waiting(userId);
            const stocked = yield* pantry.read(userId);
            const fresh = linesToBuy(lines, waiting, stocked);
            if (fresh.length > 0) yield* items.addPlannedLines(userId, id, fresh);
            return yield* items.list(userId);
          }),
        );
      });

      const check = Effect.fn('Shopping.check')(function* (
        userId: UserId,
        id: ShoppingItemId,
        checked: boolean,
      ) {
        const item = yield* items.check(userId, id, checked);
        if (item === undefined) return yield* ShoppingItemNotFound.make({});
        return item;
      });

      const remove = Effect.fn('Shopping.remove')(function* (userId: UserId, id: ShoppingItemId) {
        const removed = yield* items.remove(userId, id);
        if (!removed) return yield* ShoppingItemNotFound.make({});
      });

      const clear = Effect.fn('Shopping.clear')(function* (userId: UserId, onlyChecked: boolean) {
        yield* items.clear(userId, onlyChecked);
      });

      return Shopping.of({ list, add, addFromPlanned, check, remove, clear });
    }),
  );
}
