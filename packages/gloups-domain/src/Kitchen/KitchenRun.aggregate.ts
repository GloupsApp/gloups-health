import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { mustOwn } from '../owned.ts';
import { KitchenAsked } from './AskKitchen.command.ts';
import { CancelRun, RunCancelled } from './CancelRun.command.ts';
import { EndRun, RunEnded } from './EndRun.command.ts';
import { ExpireRun } from './ExpireRun.command.ts';
import { FailRun, RunFailed } from './FailRun.command.ts';
import { isKitchenRunId, KitchenRunId } from './KitchenRun.id.ts';
import { foldRun, keptParts, RunState, unasked } from './KitchenRun.state.ts';
import { RestartRun, RunRestarted } from './RestartRun.command.ts';
import { PartWritten, WritePart } from './WritePart.command.ts';

/** Whether this attempt may still write: the run is open, and no later attempt took over. */
const mayWrite = ({ attempt, status }: RunState, command: { readonly attempt: number }) =>
  status === 'writing' && command.attempt === attempt;

/** One request to the model for meals to come, from the wish to its answer. */
export class KitchenRun extends Domain.Aggregate('KitchenRun', {
  id: KitchenRunId,
  state: RunState,
  initial: unasked,
  commands: [CancelRun, RestartRun, WritePart, EndRun, FailRun, ExpireRun],
  events: [KitchenAsked],
  keyOf: (command) => command.run,
  transitions: {
    /** Nothing is recorded but on an open run, and the question that opens one. */
    WhatIsOverStaysAsItIs: ({ before, events }) =>
      before.status === 'writing' ||
      Arr.every(events, ({ _tag }) => before.status === 'unasked' && _tag === 'KitchenAsked'),
  },
  decide: {
    CancelRun: Effect.fn(function* ({ parts, status }, { run }) {
      yield* mustOwn(run, isKitchenRunId);
      return status === 'writing' ? [RunCancelled.make({ unread: parts.length === 0 })] : [];
    }),
    RestartRun: (run, { attempt }) => {
      if (run.status !== 'writing' || attempt < run.attempt) return [];
      const same = attempt === run.attempt && keptParts(run).length === run.parts.length;
      return same ? [] : [RunRestarted.make({ attempt })];
    },
    WritePart: (run, command) => (mayWrite(run, command) ? [PartWritten.make({ part: command.part })] : []),
    EndRun: (run, command) => (mayWrite(run, command) ? [RunEnded.make({ outcome: command.outcome })] : []),
    FailRun: (run, command) => (mayWrite(run, command) ? [RunFailed.make({ reason: command.reason })] : []),
    ExpireRun: ({ status }) => (status === 'writing' ? [RunFailed.make({ reason: 'ai_overloaded' })] : []),
  },
  evolve: foldRun,
}) {}
