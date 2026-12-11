import { DateTime, Function } from 'effect';
import type { QuotaState } from '../../shared/domain/quota';
import { isPaid } from './billing';

export interface QuotaAccount {
  readonly tier: string;
  /** The end of the paid period the store gave, if it gave one. */
  readonly paidUntil: Date | null;
  readonly quotaDate: Date | null;
  readonly quotaUsed: number;
  readonly coachWeek: Date | null;
  readonly coachUsed: number;
}

const UNLIMITED: QuotaState = { used: 0, limit: null, remaining: null };

export const metered: {
  (limit: number): (used: number) => QuotaState;
  (used: number, limit: number): QuotaState;
} = Function.dual(
  2,
  (used: number, limit: number): QuotaState => ({ used, limit, remaining: Math.max(0, limit - used) }),
);

export const dailyState: {
  (now: Date, limit: number): (account: QuotaAccount) => QuotaState;
  (account: QuotaAccount, now: Date, limit: number): QuotaState;
} = Function.dual(3, (account: QuotaAccount, now: Date, limit: number): QuotaState => {
  if (isPaid(account.tier, account.paidUntil, now)) return UNLIMITED;
  const used = sameDay(account.quotaDate, now) ? account.quotaUsed : 0;
  return metered(used, limit);
});

export const weeklyState: {
  (now: Date, limit: number): (account: QuotaAccount) => QuotaState;
  (account: QuotaAccount, now: Date, limit: number): QuotaState;
} = Function.dual(3, (account: QuotaAccount, now: Date, limit: number): QuotaState => {
  if (isPaid(account.tier, account.paidUntil, now)) return UNLIMITED;
  const used = sameWeek(account.coachWeek, now) ? account.coachUsed : 0;
  return metered(used, limit);
});

/** Quotas turn over at midnight UTC, and their weeks start on a Monday. */
function utcStartOf(date: Date, part: 'day' | 'week') {
  return DateTime.startOf(DateTime.fromDateUnsafe(date), part, { weekStartsOn: 1 });
}

export function startOfDay(date: Date): Date {
  return DateTime.toDate(utcStartOf(date, 'day'));
}

/** The coach quota runs by week, so a heavy Sunday does not eat the month. */
export function startOfWeek(date: Date): Date {
  return DateTime.toDate(utcStartOf(date, 'week'));
}

export function startOfNextDay(date: Date): Date {
  return utcStartOf(date, 'day').pipe(DateTime.add({ days: 1 }), DateTime.toDate);
}

export function startOfNextWeek(date: Date): Date {
  return utcStartOf(date, 'week').pipe(DateTime.add({ weeks: 1 }), DateTime.toDate);
}

function sameDay(stored: Date | null, now: Date): boolean {
  return stored !== null && stored.getTime() === startOfDay(now).getTime();
}

function sameWeek(stored: Date | null, now: Date): boolean {
  return stored !== null && stored.getTime() === startOfWeek(now).getTime();
}
