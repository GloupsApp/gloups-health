import * as Domain from '@alchemy.run/domain';

import { personOf } from '../owned.ts';
import { CoachThread } from './CoachThread.aggregate.ts';
import { CoachTurn } from './CoachTurn.aggregate.ts';
import { isWriting } from './CoachTurn.state.ts';
import { LeverSet, SetLever } from './SetLever.command.ts';
import { TurnClosed } from './TurnClosed.rejection.ts';

/** The thread is read with the turn, so a run stopped by an erasure cannot begin the thread again. */
export class SettingLever extends Domain.Decision(SetLever, {
  reads: { turn: CoachTurn, thread: CoachThread },
  keyOf: ({ turn }) => ({ turn, thread: personOf(turn) }),
  decide: ({ thread, turn }, { attempt, lever }) =>
    isWriting({ turn: turn.state, attempt }) ? [thread.record(LeverSet.make({ lever }))] : TurnClosed.make(),
}) {}
