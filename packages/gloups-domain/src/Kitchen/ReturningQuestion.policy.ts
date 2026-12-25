import * as Domain from '@alchemy.run/domain';
import * as Effect from 'effect/Effect';

import { Account } from '../Account/Account.aggregate.ts';
import { ReturnAllowance } from '../Account/ReturnAllowance.command.ts';
import { wasAnswered } from '../Ai/Failure.ts';
import { personOf } from '../owned.ts';
import { RunCancelled } from './CancelRun.command.ts';
import { RunEnded } from './EndRun.command.ts';
import { RunFailed } from './FailRun.command.ts';
import { KitchenRun } from './KitchenRun.aggregate.ts';
import { questionOf } from './KitchenRun.id.ts';

/** Gives a question back when nothing came of it: no answer, no room for one, or stopped before a word. */
export class ReturningQuestion extends Domain.Policy('ReturningQuestion', {
  from: KitchenRun,
  on: [RunFailed, RunEnded, RunCancelled],
}) {}

/** Whether the model answered: not when it was away, nor when there was no room to ask. */
const isWasted = (event: RunFailed | RunEnded | RunCancelled) =>
  event._tag === 'RunCancelled' ||
  (event._tag === 'RunFailed' && (event.reason === 'batch_not_found' || wasAnswered(event.reason)));

const isOwedBack = (event: RunFailed | RunEnded | RunCancelled) =>
  event._tag === 'RunFailed' || (event._tag === 'RunEnded' ? event.outcome === 'full' : event.unread);

export const ReturningQuestionLive = ReturningQuestion.toLayer(
  Effect.gen(function* () {
    const accounts = yield* Account;
    return Effect.fn(function* ({ event, source: { id: run } }) {
      if (!isOwedBack(event)) return;
      yield* accounts.send(ReturnAllowance.make({ person: personOf(run), runId: questionOf(run), wasted: isWasted(event) }));
    });
  }),
);
