import * as Domain from '@alchemy.run/domain';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import { Activity } from 'effect/workflow';

import { CurrentPerson } from '../CurrentPerson.context.ts';
import { personOf } from '../owned.ts';
import { CancelTurn } from './CancelTurn.command.ts';
import { CoachTurn } from './CoachTurn.aggregate.ts';
import { DeleteTurn } from './DeleteTurn.rewrite.ts';
import { TurnId } from './Turn.id.ts';

/** Forgets the turns of one clearing, one step at a time, and picks up where it stopped. */
export class ForgetTurns extends Domain.Saga('ForgetTurns', {
  /** The clearing: a thread can be cleared again. */
  key: Schema.String,
  input: { turns: Schema.Array(TurnId) },
}) {}

export const ForgetTurnsLive = ForgetTurns.toLayer(
  Effect.gen(function* () {
    const coachTurns = yield* CoachTurn;
    return Effect.fn(function* ({ turns }: { readonly turns: readonly TurnId[] }) {
      yield* Effect.forEach(
        turns,
        (turn) =>
          Activity.make({
            name: `forget:${turn}`,
            // Stopped before it goes, so that what it did not use is given back.
            execute: coachTurns.send(CancelTurn.make({ turn })).pipe(
              Effect.provideService(CurrentPerson, { personId: personOf(turn) }),
              Effect.andThen(coachTurns.rewrite(turn, DeleteTurn.make())),
              Effect.asVoid,
              Effect.orDie,
            ),
          }),
        { concurrency: 1, discard: true },
      );
    });
  }),
);
