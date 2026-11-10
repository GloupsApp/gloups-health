import { dayKey, type Meal, type MealTip, type TipAction } from '@gloups/contracts';
import { Clock, Context, Effect, Layer, Schema } from 'effect';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import { InvalidTipAction, tipsWorthShowing } from '../domain/tips';
import { TipJournal, TipWriter, type TipUpstream } from './tip-ports';

export class TipMealNotFound extends Schema.TaggedError<TipMealNotFound, { readonly brand: unique symbol }>()(
  'TipMealNotFound',
  {},
) {}

export class Tips extends Context.Service<
  Tips,
  {
    /** What could make a meal just logged lighter, when anything is worth saying. */
    suggest(userId: UserId, mealId: string, language: Language): Effect.Effect<MealTip[], TipMealNotFound>;
    /** A proposal taken is a choice, not a correction: the estimate learns nothing from it. */
    apply(
      userId: UserId,
      mealId: string,
      action: TipAction,
    ): Effect.Effect<Meal, InvalidTipAction | TipUpstream>;
  }
>()('gloups/coaching/Tips') {
  static readonly layer = Layer.effect(
    Tips,
    Effect.gen(function* () {
      const journal = yield* TipJournal;
      const writer = yield* TipWriter;

      const suggest = Effect.fn('Tips.suggest')(function* (userId: UserId, mealId: string, language: Language) {
        const now = new Date(yield* Clock.currentTimeMillis);
        const meal = yield* journal.meal(userId, mealId);
        if (meal === undefined) return yield* new TipMealNotFound();

        // Fat the estimate only assumed is still being asked about: trimming it
        // before the answer proposes to cut what may not be on the plate.
        const lines = meal.items.filter((item) => !item.hidden);
        if (meal.status !== 'analyzed' || lines.length === 0) return [];

        const day = yield* journal.day(userId, dayKey(meal.eatenAt, meal.timeZone ?? 'Europe/Paris'), now);
        const proposed = yield* writer.write({ userId, meal, lines, day, language });
        return tipsWorthShowing(proposed, lines, meal.items.length);
      });

      const apply = Effect.fn('Tips.apply')(function* (userId: UserId, mealId: string, action: TipAction) {
        if (action.kind === 'remove') return yield* journal.removeItem(userId, mealId, action.itemId);
        if (action.kind === 'resize' && action.quantity !== undefined) {
          return yield* journal.resize(userId, mealId, action.itemId, action.quantity);
        }
        if (action.kind === 'swap' && action.name !== undefined) {
          return yield* journal.swapItem(userId, mealId, action.itemId, action.name);
        }
        return yield* new InvalidTipAction();
      });

      return Tips.of({ suggest, apply });
    }),
  );
}
