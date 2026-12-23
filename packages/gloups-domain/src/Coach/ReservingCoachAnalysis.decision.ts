import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { Account } from '../Account/Account.aggregate.ts';
import { reserveAnalysis } from '../Account/allowance.ts';
import { personOf } from '../owned.ts';
import { CoachTurn } from './CoachTurn.aggregate.ts';
import { gestureRunOf, isWriting } from './CoachTurn.state.ts';
import { CoachAnalysisReserved, ReserveCoachAnalysis } from './ReserveCoachAnalysis.command.ts';
import { TurnClosed } from './TurnClosed.rejection.ts';

/** The turn knows of every analysis it was given, so none is lost with a run that dies. */
export class ReservingCoachAnalysis extends Domain.Decision(ReserveCoachAnalysis, {
  reads: { turn: CoachTurn, account: Account },
  keyOf: ({ turn }) => ({ turn, account: personOf(turn) }),
  decide: Effect.fn(function* ({ account, turn }, { attempt, callId, turn: id }, { now }) {
    if (!isWriting({ turn: turn.state, attempt })) return yield* TurnClosed.make();
    const runId = gestureRunOf({ turn: id, callId });
    const reserved = yield* reserveAnalysis({ account: account.state, runId, now });
    return Arr.flatMap(reserved, (event) => [
      account.record(event),
      turn.record(CoachAnalysisReserved.make({ callId })),
    ]);
  }),
}) {}
