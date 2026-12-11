import { Context, type Effect } from 'effect';
import type { QuotaState } from '../../shared/domain/quota';
import type { AccountGone, QuotaExhausted } from '../../shared/domain/refusals';
import type { UserId } from '../../shared/domain/user-id';

/** The questions a person may still ask this week. */
export class CoachAllowance extends Context.Service<
  CoachAllowance,
  {
    consume(userId: UserId, now: Date): Effect.Effect<QuotaState, AccountGone | QuotaExhausted>;
    release(userId: UserId, now: Date): Effect.Effect<void>;
  }
>()('@gloups/server/planning/application/coach-allowance/CoachAllowance') {}
