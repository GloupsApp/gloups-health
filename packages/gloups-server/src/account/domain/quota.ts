import { DateTime } from 'effect';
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

export function metered(used: number, limit: number): QuotaState {
  return { used, limit, remaining: Math.max(0, limit - used) };
}

export function dailyState(account: QuotaAccount, now: Date, limit: number): QuotaState {
  if (isPaid(account.tier, account.paidUntil, now)) return UNLIMITED;
  const used = sameDay(account.quotaDate, now) ? account.quotaUsed : 0;
  return metered(used, limit);
}

export function weeklyState(account: QuotaAccount, now: Date, limit: number): QuotaState {
  if (isPaid(account.tier, account.paidUntil, now)) return UNLIMITED;
  const used = sameWeek(account.coachWeek, now) ? account.coachUsed : 0;
  return metered(used, limit);
}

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
  return DateTime.toDate(DateTime.add(utcStartOf(date, 'day'), { days: 1 }));
}

export function startOfNextWeek(date: Date): Date {
  return DateTime.toDate(DateTime.add(utcStartOf(date, 'week'), { weeks: 1 }));
}

function sameDay(stored: Date | null, now: Date): boolean {
  return stored !== null && stored.getTime() === startOfDay(now).getTime();
}

function sameWeek(stored: Date | null, now: Date): boolean {
  return stored !== null && stored.getTime() === startOfWeek(now).getTime();
}
