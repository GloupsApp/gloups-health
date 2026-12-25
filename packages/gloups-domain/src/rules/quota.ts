import { dual } from 'effect/Function';

import { isPaid, type PlanFacts } from './billing.ts';
import { addDays, dayWindow, mondayOf, utcDay } from './calendar.ts';

/** What the free plan gives: analyses a day, and questions to the coach a week. */
export const FREE_ANALYSES_PER_DAY = 3;
export const FREE_QUESTIONS_PER_WEEK = 10;
/**
 * How many wasted analyses come back in a day, and wasted questions in a week.
 * Each was paid to the model, so this bounds what a free account can cost.
 */
export const MAX_WASTED = 5;

/** What an account reserved, by the id of the run it went to. */
export interface AllowanceFacts {
  readonly plan: PlanFacts;
  /** The UTC day the ids were reserved on. */
  readonly analyses: { readonly on: string; readonly ids: readonly string[] };
  /** The Monday of the UTC week the ids were reserved in. */
  readonly questions: { readonly week: string; readonly ids: readonly string[] };
}

export interface QuotaState {
  readonly used: number;
  /** null means unlimited: JSON has no Infinity, so say it in the type. */
  readonly limit: number | null;
  readonly remaining: number | null;
}

const UNLIMITED: QuotaState = { used: 0, limit: null, remaining: null };

function metered(used: number, limit: number): QuotaState {
  return { used, limit, remaining: Math.max(0, limit - used) };
}

/** Quotas turn over at midnight UTC, and their weeks start on a Monday, so a heavy Sunday does not eat the month. */
export function quotaWeek(now: number): string {
  return mondayOf(utcDay(now));
}

function startOf(date: string): number {
  return dayWindow(date, 'UTC').start;
}

export function analysesResetAt(now: number): number {
  return startOf(addDays(utcDay(now), 1));
}

export function questionsResetAt(now: number): number {
  return startOf(addDays(quotaWeek(now), 7));
}

export const analysesState: {
  (now: number): (account: Pick<AllowanceFacts, 'plan' | 'analyses'>) => QuotaState;
  (account: Pick<AllowanceFacts, 'plan' | 'analyses'>, now: number): QuotaState;
} = dual(2, (account: Pick<AllowanceFacts, 'plan' | 'analyses'>, now: number): QuotaState => {
  if (isPaid(account.plan, now)) return UNLIMITED;
  const { on, ids } = account.analyses;
  return metered(on === utcDay(now) ? ids.length : 0, FREE_ANALYSES_PER_DAY);
});

export const questionsState: {
  (now: number): (account: Pick<AllowanceFacts, 'plan' | 'questions'>) => QuotaState;
  (account: Pick<AllowanceFacts, 'plan' | 'questions'>, now: number): QuotaState;
} = dual(2, (account: Pick<AllowanceFacts, 'plan' | 'questions'>, now: number): QuotaState => {
  if (isPaid(account.plan, now)) return UNLIMITED;
  const { week, ids } = account.questions;
  return metered(week === quotaWeek(now) ? ids.length : 0, FREE_QUESTIONS_PER_WEEK);
});
