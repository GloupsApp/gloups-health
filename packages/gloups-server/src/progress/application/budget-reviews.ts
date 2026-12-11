import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type {
  Adjustment,
  ReviewAccount,
  ReviewOutcome,
  ReviewProfile,
  ReviewWindow,
} from '../domain/budget-review';

/** Where budget reviews and their verdicts are kept. */
export class BudgetReviews extends Context.Service<
  BudgetReviews,
  {
    /** The one the screen has not shown yet, or null. */
    pending(userId: UserId): Effect.Effect<Adjustment | null>;
    acknowledge(userId: UserId, now: Date): Effect.Effect<void>;
    /** The last move that can still be taken back. */
    latestMove(userId: UserId): Effect.Effect<{ readonly id: string; readonly deltaKcal: number } | undefined>;
    /** Puts the calories back, and answers whether the move was still there. */
    undo(
      userId: UserId,
      move: { readonly id: string; readonly deltaKcal: number },
      now: Date,
    ): Effect.Effect<boolean>;
    account(userId: UserId): Effect.Effect<ReviewAccount>;
    profile(userId: UserId): Effect.Effect<ReviewProfile | undefined>;
    window(userId: UserId, since: Date, now: Date): Effect.Effect<ReviewWindow>;
    /**
     * Keeps the outcome unless another review got there first, and answers
     * whether a verdict was recorded.
     */
    finish(userId: UserId, previous: ReviewAccount, outcome: ReviewOutcome): Effect.Effect<boolean>;
  }
>()('@gloups/server/progress/application/budget-reviews/BudgetReviews') {}
