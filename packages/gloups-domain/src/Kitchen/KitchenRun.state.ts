import * as Schema from 'effect/Schema';

import type { KitchenAsked } from './AskKitchen.command.ts';
import type { RunEnded } from './EndRun.command.ts';
import type { RunFailed } from './FailRun.command.ts';
import type { RunRestarted } from './RestartRun.command.ts';
import { Part, RunFailure, Wish } from './Wish.ts';
import type { PartWritten } from './WritePart.command.ts';

/** Where a run is and what it has written. The aggregate decides on it and `KitchenRunSheet` shows it. */
export const RunState = Schema.Struct({
  status: Schema.Literals([
    'unasked',
    'writing',
    'done',
    /** Nothing was asked of the model: the days have no room left for a meal. */
    'full',
    'failed',
    'cancelled',
  ]),
  /** Null until it is asked for. */
  wish: Schema.NullOr(Wish),
  /** The run that may write: 0 until the first begins. What an earlier one still sends is ignored. */
  attempt: Schema.Int,
  parts: Schema.Array(Part),
  failure: Schema.NullOr(RunFailure),
});
export type RunState = typeof RunState.Type;

export const unasked: RunState = { status: 'unasked', wish: null, attempt: 0, parts: [], failure: null };

/** What stays when the answer starts over: the meals of a week are on their days already. */
export function keptParts({ parts, wish }: RunState): RunState['parts'] {
  return wish !== null && wish._tag === 'Week' ? parts : [];
}

/** One fold for the aggregate and its view. */
export const foldRun = {
  KitchenAsked: (run: RunState, { wish }: KitchenAsked): RunState => ({ ...run, status: 'writing', wish }),
  RunRestarted: (run: RunState, { attempt }: RunRestarted): RunState => ({ ...run, attempt, parts: keptParts(run) }),
  PartWritten: (run: RunState, { part }: PartWritten): RunState => ({ ...run, parts: [...run.parts, part] }),
  RunEnded: (run: RunState, { outcome }: RunEnded): RunState => ({ ...run, status: outcome }),
  RunFailed: (run: RunState, { reason }: RunFailed): RunState => ({ ...run, status: 'failed', failure: reason }),
  RunCancelled: (run: RunState): RunState => ({ ...run, status: 'cancelled' }),
};
