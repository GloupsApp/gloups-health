import { Layer } from 'effect';
import type { Quota } from '../../account/application/quota';
import { CoachAllowance } from '../application/coach-allowance';

export function coachAllowanceLayer(quota: Quota['Service']) {
  return Layer.succeed(
    CoachAllowance,
    CoachAllowance.of({
      consume: (userId, now) => quota.consumeCoach(userId, now),
      release: (userId, now) => quota.releaseCoach(userId, now),
    }),
  );
}
