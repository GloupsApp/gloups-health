import { Effect, Layer } from 'effect';
import { Quota } from '../../account/application/quota';
import { CoachAllowance } from '../application/coach-allowance';

export const coachAllowanceLayer = Layer.effect(
  CoachAllowance,
  Effect.gen(function* () {
    const quota = yield* Quota;
    return CoachAllowance.of({
      consume: (userId, now) => quota.consumeCoach(userId, now),
      release: (userId, now) => quota.releaseCoach(userId, now),
    });
  }),
);
