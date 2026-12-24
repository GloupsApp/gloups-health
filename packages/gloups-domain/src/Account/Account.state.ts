import * as Arr from 'effect/Array';
import * as Schema from 'effect/Schema';

import { Instant } from '../rules/calendar.ts';
import { DEFAULT_KITCHEN, Kitchen } from '../rules/kitchen.ts';
import type { HealthConsentGiven } from './GiveHealthConsent.command.ts';
import type { QuestionReserved } from './QuestionReserved.event.ts';
import type { PlanEnded, PlanStarted } from './RecordStoreEvent.command.ts';
import type { AnalysisReserved } from './ReserveAnalysis.command.ts';
import type { AnalysisReturned, QuestionReturned } from './ReturnAllowance.command.ts';
import type { KitchenSet } from './ChangeKitchen.command.ts';

/**
 * What is known of an account. The aggregate decides on it and `Me` shows it,
 * so it has one shape: whether it pays now, and what it has left, are read off
 * it with `isPaid`, `analysesState` and `questionsState`.
 */
export const AccountState = Schema.Struct({
  /** Null until they agree. */
  consent: Schema.NullOr(Schema.Struct({ version: Schema.Int, givenAt: Instant })),
  kitchen: Kitchen,
  plan: Schema.Struct({
    paid: Schema.Boolean,
    paidUntil: Schema.NullOr(Instant),
    /** When the store last spoke: what it said before that changes nothing. */
    saidAt: Instant,
  }),
  /** The runs the analyses of one UTC day went to, and how many came back wasted. */
  analyses: Schema.Struct({ on: Schema.String, ids: Schema.Array(Schema.String), wasted: Schema.Int }),
  /** The same for the questions of one UTC week, by its Monday. */
  questions: Schema.Struct({ week: Schema.String, ids: Schema.Array(Schema.String), wasted: Schema.Int }),
});
export type AccountState = typeof AccountState.Type;

export const newAccount: AccountState = {
  consent: null,
  kitchen: DEFAULT_KITCHEN,
  plan: { paid: false, paidUntil: null, saidAt: 0 },
  analyses: { on: '', ids: [], wasted: 0 },
  questions: { week: '', ids: [], wasted: 0 },
};

interface Allowance {
  readonly ids: readonly string[];
  readonly wasted: number;
}

function withoutRun<A extends Allowance>(allowance: A, { runId, wasted }: AnalysisReturned | QuestionReturned): A {
  return {
    ...allowance,
    ids: Arr.filter(allowance.ids, (id) => id !== runId),
    wasted: allowance.wasted + (wasted ? 1 : 0),
  };
}

/** One fold for the aggregate, its view, and the phone that predicts it. */
export const foldAccount = {
  HealthConsentGiven: (account: AccountState, event: HealthConsentGiven): AccountState => ({
    ...account,
    consent: { version: event.version, givenAt: event.givenAt },
  }),
  KitchenSet: (account: AccountState, event: KitchenSet): AccountState => ({ ...account, kitchen: event.kitchen }),
  PlanStarted: (account: AccountState, event: PlanStarted): AccountState => ({
    ...account,
    plan: { paid: true, paidUntil: event.paidUntil, saidAt: event.saidAt },
  }),
  PlanEnded: (account: AccountState, event: PlanEnded): AccountState => ({
    ...account,
    plan: { ...account.plan, paid: false, saidAt: event.saidAt },
  }),
  AnalysisReserved: (account: AccountState, { on, runId }: AnalysisReserved): AccountState => ({
    ...account,
    analyses:
      account.analyses.on === on
        ? { ...account.analyses, ids: [...account.analyses.ids, runId] }
        : { on, ids: [runId], wasted: 0 },
  }),
  AnalysisReturned: (account: AccountState, event: AnalysisReturned): AccountState => ({
    ...account,
    analyses: withoutRun(account.analyses, event),
  }),
  QuestionReserved: (account: AccountState, { runId, week }: QuestionReserved): AccountState => ({
    ...account,
    questions:
      account.questions.week === week
        ? { ...account.questions, ids: [...account.questions.ids, runId] }
        : { week, ids: [runId], wasted: 0 },
  }),
  QuestionReturned: (account: AccountState, event: QuestionReturned): AccountState => ({
    ...account,
    questions: withoutRun(account.questions, event),
  }),
};
