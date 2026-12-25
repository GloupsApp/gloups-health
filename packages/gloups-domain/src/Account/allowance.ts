import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { utcDay } from '../rules/calendar.ts';
import { analysesResetAt, analysesState, questionsResetAt, questionsState, quotaWeek } from '../rules/quota.ts';
import type { AccountState } from './Account.state.ts';
import { QuestionReserved } from './QuestionReserved.event.ts';
import { QuotaExhausted } from './QuotaExhausted.rejection.ts';
import { AnalysisReserved } from './ReserveAnalysis.command.ts';

interface Asked {
  readonly account: AccountState;
  /**
   * What the allowance goes to. Asked for again, it costs nothing more, so
   * whoever starts a run must first check that the account does not hold it:
   * its name comes from the phone, and one used twice would be a free run.
   */
  readonly runId: string;
  readonly now: DateTime.Utc;
}

/**
 * What to record on the account to set an analysis aside: nothing for someone
 * who pays, or for a run that holds one already. The decisions that start a run
 * record it in the same step as the run.
 */
export const reserveAnalysis = Effect.fn('reserveAnalysis')(function* ({ account, now, runId }: Asked) {
  const at = DateTime.toEpochMillis(now);
  if (Arr.contains(account.analyses.ids, runId)) return [];
  const { remaining } = analysesState(account, at);
  if (remaining === null) return [];
  if (remaining === 0) return yield* QuotaExhausted.make({ resetsAt: analysesResetAt(at) });
  return [AnalysisReserved.make({ runId, on: utcDay(at) })];
});

/** The same for a question to the coach. */
export const reserveQuestion = Effect.fn('reserveQuestion')(function* ({ account, now, runId }: Asked) {
  const at = DateTime.toEpochMillis(now);
  if (Arr.contains(account.questions.ids, runId)) return [];
  const { remaining } = questionsState(account, at);
  if (remaining === null) return [];
  if (remaining === 0) return yield* QuotaExhausted.make({ resetsAt: questionsResetAt(at) });
  return [QuestionReserved.make({ runId, week: quotaWeek(at) })];
});
