import type { QuotaState } from '../../shared/domain/quota';

export interface QuotaAccount {
  readonly tier: string;
  readonly quotaDate: Date | null;
  readonly quotaUsed: number;
  readonly coachWeek: Date | null;
  readonly coachUsed: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const UNLIMITED: QuotaState = { used: 0, limit: null, remaining: null };

export function metered(used: number, limit: number): QuotaState {
  return { used, limit, remaining: Math.max(0, limit - used) };
}

export function dailyState(account: QuotaAccount, now: Date, limit: number): QuotaState {
  if (account.tier === 'paid') return UNLIMITED;
  const used = sameDay(account.quotaDate, now) ? account.quotaUsed : 0;
  return metered(used, limit);
}

export function weeklyState(account: QuotaAccount, now: Date, limit: number): QuotaState {
  if (account.tier === 'paid') return UNLIMITED;
  const used = sameWeek(account.coachWeek, now) ? account.coachUsed : 0;
  return metered(used, limit);
}

export function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** The coach quota runs by week, so a heavy Sunday does not eat the month. */
export function startOfWeek(date: Date): Date {
  const day = startOfDay(date);
  const weekday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - weekday * DAY_MS);
}

export function startOfNextDay(date: Date): Date {
  return new Date(startOfDay(date).getTime() + DAY_MS);
}

export function startOfNextWeek(date: Date): Date {
  return new Date(startOfWeek(date).getTime() + 7 * DAY_MS);
}

function sameDay(stored: Date | null, now: Date): boolean {
  return stored !== null && stored.getTime() === startOfDay(now).getTime();
}

function sameWeek(stored: Date | null, now: Date): boolean {
  return stored !== null && stored.getTime() === startOfWeek(now).getTime();
}
