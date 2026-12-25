import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { Account } from '../Account/Account.aggregate.ts';
import { reserveQuestion } from '../Account/allowance.ts';
import { mustOwn, personOf } from '../owned.ts';
import { AskCoach, CoachAsked, TurnOpened } from './AskCoach.command.ts';
import { CoachThread } from './CoachThread.aggregate.ts';
import { CoachTurn } from './CoachTurn.aggregate.ts';
import { isTurnId } from './Turn.id.ts';
import { TurnOpen } from './TurnOpen.rejection.ts';

/** A question is set aside in the same step as the turn that needs it, or neither happens. */
export class AskingCoach extends Domain.Decision(AskCoach, {
  reads: { turn: CoachTurn, thread: CoachThread, account: Account },
  keyOf: ({ turn }) => ({ turn, thread: personOf(turn), account: personOf(turn) }),
  decide: Effect.fn(function* ({ account, thread, turn }, { language, message, turn: id }, { now }) {
    yield* mustOwn(id, isTurnId);
    // Asked already. A cleared turn is forgotten, but the account still holds its name, which pays for nothing else.
    if (turn.state._tag !== 'New' || Arr.contains(account.state.questions.ids, id)) return [];
    if (thread.state.open !== null) return yield* TurnOpen.make();
    const reserved = yield* reserveQuestion({ account: account.state, runId: id, now });
    return [
      turn.record(CoachAsked.make({ message, language })),
      thread.record(TurnOpened.make({ turn: id })),
      ...Arr.map(reserved, (event) => account.record(event)),
    ];
  }),
}) {}
