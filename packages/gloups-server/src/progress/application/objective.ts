import { Context, DateTime, Effect, Layer } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import { reviewBudget, reviewSchedule, tomorrow, type Adjustment } from '../domain/budget-review';
import { AdjustmentNotFound } from '../domain/errors';
import { BudgetReviews } from './budget-reviews';

/**
 * Closes the loop the formulas leave open. Mifflin-St Jeor and the 7700 kcal
 * per kilo are population averages, out by up to fifteen percent on any one
 * body, and a photo's portions carry an error of their own. Both show up as
 * the same symptom: the weight does not move the way it was asked to.
 *
 * So every fortnight the last four weeks are read as an energy balance: what
 * was logged, minus what the scale says the body stored, is what this person
 * actually spends. The objective moves half way towards that figure plus the
 * asked deficit, only when the window is honestly logged and weighed, and
 * never by more than two hundred calories at a time. Reading the intake keeps
 * the loop from chasing a flat scale that comes from eating over the day.
 */
export class Objective extends Context.Service<
  Objective,
  {
    pending(userId: UserId): Effect.Effect<Adjustment | null>;
    acknowledge(userId: UserId): Effect.Effect<void>;
    /** Puts the calories back: the person disagreed, and that is allowed. */
    undo(userId: UserId): Effect.Effect<void, AdjustmentNotFound>;
    /**
     * Runs when the day is read, where it costs one query and almost always
     * stops there: the next review has a date, a fortnight after a verdict and
     * a day after a window too thin to judge.
     */
    review(userId: UserId, now: Date): Effect.Effect<void>;
  }
>()('@gloups/server/progress/application/objective') {
  static readonly layer = Layer.effect(
    Objective,
    Effect.gen(function* () {
      const reviews = yield* BudgetReviews;

      const pending = Effect.fn('Objective.pending')(function* (userId: UserId) {
        return yield* reviews.pending(userId);
      });

      const acknowledge = Effect.fn('Objective.acknowledge')(function* (userId: UserId) {
        const now = yield* DateTime.nowAsDate;
        yield* reviews.acknowledge(userId, now);
      });

      const undo = Effect.fn('Objective.undo')(function* (userId: UserId) {
        const move = yield* reviews.latestMove(userId);
        if (move === undefined) return yield* AdjustmentNotFound.make({});

        const now = yield* DateTime.nowAsDate;
        const undone = yield* reviews.undo(userId, move, now);
        if (!undone) return yield* AdjustmentNotFound.make({});
      });

      const review = Effect.fn('Objective.review')(function* (userId: UserId, now: Date) {
        const account = yield* reviews.account(userId);
        const { due, since, windowDays } = reviewSchedule(account, now);
        if (due > now) return;

        const [profile, window] = yield* Effect.all(
          [reviews.profile(userId), reviews.window(userId, since, now)],
          { concurrency: 'unbounded' },
        );
        if (profile === undefined) {
          yield* reviews.finish(userId, account, { reviewAfter: tomorrow(now) });
          return;
        }

        const outcome = reviewBudget(account, profile, window, windowDays, now);
        const recorded = yield* reviews.finish(userId, account, outcome);
        if (recorded && outcome.budgetAdjustKcal !== undefined) {
          yield* Effect.logInfo('Recorded a budget adjustment');
        }
      });

      return Objective.of({ pending, acknowledge, undo, review });
    }),
  );
}
