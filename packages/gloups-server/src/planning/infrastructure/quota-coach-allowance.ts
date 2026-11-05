import { Effect, Layer } from 'effect';
import type { QuotaService } from '../../quota/quota.service';
import type { UserId } from '../../shared/domain/user-id';
import { CoachAllowance } from '../application/coach-allowance';

/** A person out of questions stays an HTTP refusal: the router reads it from the defect. */
export function coachAllowanceLayer(quota: QuotaService) {
  return Layer.succeed(
    CoachAllowance,
    CoachAllowance.of({
      consume: (userId: UserId, now: Date) => quota.consumeCoach(userId, now).pipe(Effect.orDie),
      release: (userId: UserId, now: Date) => quota.releaseCoach(userId, now).pipe(Effect.orDie),
    }),
  );
}
