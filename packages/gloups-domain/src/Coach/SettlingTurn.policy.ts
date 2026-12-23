import * as Domain from '@alchemy.run/domain';
import * as Effect from 'effect/Effect';

import { Account } from '../Account/Account.aggregate.ts';
import { ReturnAllowance } from '../Account/ReturnAllowance.command.ts';
import { personOf } from '../owned.ts';
import { TurnCancelled } from './CancelTurn.command.ts';
import { CoachThread } from './CoachThread.aggregate.ts';
import { CoachTurn } from './CoachTurn.aggregate.ts';
import { EndTurn } from './EndTurn.command.ts';
import { TurnFailed } from './FailTurn.command.ts';
import { TurnAnswered } from './FinishTurn.command.ts';

/** Once a turn is over, what it did not use is given back and the next question can come. */
export class SettlingTurn extends Domain.Policy('SettlingTurn', {
  from: CoachTurn,
  on: [TurnAnswered, TurnFailed, TurnCancelled],
}) {}

export const SettlingTurnLive = SettlingTurn.toLayer(
  Effect.gen(function* () {
    const accounts = yield* Account;
    const threads = yield* CoachThread;
    return Effect.fn(function* ({ event, source }) {
      const person = personOf(source.id);
      // Before the thread is free: the next question may need the one given back.
      yield* Effect.forEach(event.unspent, (runId) => accounts.send(ReturnAllowance.make({ person, runId })), {
        concurrency: 1,
        discard: true,
      });
      yield* threads.send(EndTurn.make({ person, turn: source.id }));
    });
  }),
);
