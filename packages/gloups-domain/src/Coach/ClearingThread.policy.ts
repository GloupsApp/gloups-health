import * as Domain from '@alchemy.run/domain';
import * as Effect from 'effect/Effect';

import { ThreadCleared } from './ClearThread.command.ts';
import { CoachThread } from './CoachThread.aggregate.ts';
import { ForgetTurns } from './ForgetTurns.saga.ts';

/** A cleared thread has its turns forgotten. */
export class ClearingThread extends Domain.Policy('ClearingThread', { from: CoachThread, on: [ThreadCleared] }) {}

export const ClearingThreadLive = ClearingThread.toLayer(
  Effect.gen(function* () {
    const forgetting = yield* ForgetTurns;
    return Effect.fn(function* ({ envelope, event, source }) {
      yield* forgetting.start(`${source.id}.${envelope.seq}`, { turns: event.turns });
    });
  }),
);
