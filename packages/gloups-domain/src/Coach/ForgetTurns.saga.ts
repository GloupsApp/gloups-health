import * as Domain from '@alchemy.run/domain';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { CurrentPerson } from '../CurrentPerson.context.ts';
import { personOf } from '../owned.ts';
import { untilDone } from '../until-done.ts';
import { CancelTurn } from './CancelTurn.command.ts';
import { CoachThread } from './CoachThread.aggregate.ts';
import { CoachTurn } from './CoachTurn.aggregate.ts';
import { DeleteTurn } from './DeleteTurn.rewrite.ts';
import { StrikeTurns } from './StrikeTurns.command.ts';
import { TurnId } from './Turn.id.ts';

/**
 * Forgets the turns of one clearing, one step at a time, and picks up where it
 * stopped. The thread names them until all are gone.
 */
export class ForgetTurns extends Domain.Saga('ForgetTurns', {
  /** The clearing, as `<person>.<its number>`: a thread can be cleared again. */
  key: Schema.String,
  input: { turns: Schema.Array(TurnId) },
}) {}

export const ForgetTurnsLive = ForgetTurns.toLayer(
  Effect.gen(function* () {
    const coachTurns = yield* CoachTurn;
    const threads = yield* CoachThread;
    return Effect.fn(function* ({ key, turns }: { readonly key: string; readonly turns: readonly TurnId[] }) {
      yield* Effect.forEach(
        turns,
        (turn) =>
          untilDone({
            name: `forget:${turn}`,
            success: Schema.Void,
            // Stopped before it goes, so that what it did not use is given back.
            execute: coachTurns.send(CancelTurn.make({ turn })).pipe(
              Effect.provideService(CurrentPerson, { personId: personOf(turn) }),
              Effect.andThen(coachTurns.rewrite(turn, DeleteTurn.make())),
              Effect.asVoid,
            ),
          }),
        { concurrency: 1, discard: true },
      );
      yield* untilDone({
        name: 'strike',
        success: Schema.Void,
        execute: Effect.asVoid(threads.send(StrikeTurns.make({ person: personOf(key), turns }))),
      });
    });
  }),
);
