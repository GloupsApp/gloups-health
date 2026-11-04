import { ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

export class QuotaExhaustedException extends ForbiddenException {
  constructor(public readonly resetsAt: Date) {
    super({ code: 'quota_exhausted', resetsAt: resetsAt.toISOString() });
  }
}

/**
 * The whole household, or the whole test flight, in one day. Per-person quotas
 * cap what one person costs; this caps what the bill can be, whatever the
 * number of people holding a phone. Reported as a busy server rather than as a
 * spent quota, since nobody can buy their way past it.
 */
export class HouseFullException extends ServiceUnavailableException {
  constructor(resetsAt: Date) {
    super({ code: 'house_full', resetsAt: resetsAt.toISOString() });
  }
}

export interface QuotaState {
  used: number;
  /** null means unlimited: JSON has no Infinity, so say it in the type. */
  limit: number | null;
  remaining: number | null;
}

const UNLIMITED: QuotaState = { used: 0, limit: null, remaining: null };

@Injectable()
export class QuotaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private freeLimit(): number {
    return Number(this.config.get<string>('MIOUM_FREE_ANALYSES_PER_DAY', '3'));
  }

  /** Zero or unset means no ceiling: the household is its own limit. */
  private houseLimit(): number {
    return Number(this.config.get<string>('MIOUM_DAILY_ANALYSES_MAX', '0'));
  }

  /**
   * Counts what the server has answered today, across everyone. Reserved
   * before the model is called, like the personal quota, so a day that breaks
   * the ceiling stops at the ceiling rather than just past it.
   */
  private async houseUsed(now: Date): Promise<number> {
    const today = startOfDay(now);
    const rows = await this.prisma.user.aggregate({
      _sum: { quotaUsed: true },
      where: { quotaDate: today },
    });
    return rows._sum.quotaUsed ?? 0;
  }

  async peek(userId: string, now: Date = new Date()): Promise<QuotaState> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.tier === 'PAID') return UNLIMITED;

    const limit = this.freeLimit();
    const used = sameDay(user.quotaDate, now) ? user.quotaUsed : 0;
    return { used, limit, remaining: Math.max(0, limit - used) };
  }

  /**
   * Reserved before the model is called and released when the call fails, so a
   * failed analysis never costs the user an attempt.
   */
  async consume(userId: string, now: Date = new Date()): Promise<QuotaState> {
    const ceiling = this.houseLimit();
    if (ceiling > 0 && (await this.houseUsed(now)) >= ceiling) {
      throw new HouseFullException(startOfNextDay(now));
    }

    const state = await this.peek(userId, now);
    if (state.remaining === null) return state;
    if (state.remaining <= 0) {
      throw new QuotaExhaustedException(startOfNextDay(now));
    }

    const used = state.used + 1;
    await this.prisma.user.update({
      where: { id: userId },
      data: { quotaDate: startOfDay(now), quotaUsed: used },
    });

    return { used, limit: state.limit, remaining: Math.max(0, (state.limit ?? 0) - used) };
  }

  async peekCoach(userId: string, now: Date = new Date()): Promise<QuotaState> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.tier === 'PAID') return UNLIMITED;

    const limit = Number(this.config.get<string>('MIOUM_FREE_COACH_PER_WEEK', '10'));
    const used = sameWeek(user.coachWeek, now) ? user.coachUsed : 0;
    return { used, limit, remaining: Math.max(0, limit - used) };
  }

  async consumeCoach(userId: string, now: Date = new Date()): Promise<QuotaState> {
    const state = await this.peekCoach(userId, now);
    if (state.remaining === null) return state;
    if (state.remaining <= 0) {
      throw new QuotaExhaustedException(startOfNextWeek(now));
    }

    const used = state.used + 1;
    await this.prisma.user.update({
      where: { id: userId },
      data: { coachWeek: startOfWeek(now), coachUsed: used },
    });

    return { used, limit: state.limit, remaining: Math.max(0, (state.limit ?? 0) - used) };
  }

  /** The weekly counterpart: a question the model never answered costs nothing. */
  async releaseCoach(userId: string, now: Date = new Date()): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!sameWeek(user.coachWeek, now) || user.coachUsed === 0) return;

    await this.prisma.user.update({
      where: { id: userId },
      data: { coachUsed: user.coachUsed - 1 },
    });
  }

  async release(userId: string, now: Date = new Date()): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!sameDay(user.quotaDate, now) || user.quotaUsed === 0) return;

    await this.prisma.user.update({
      where: { id: userId },
      data: { quotaUsed: user.quotaUsed - 1 },
    });
  }
}

/** The coach quota runs by week, so a heavy Sunday does not eat the month. */
function startOfWeek(date: Date): Date {
  const day = startOfDay(date);
  const weekday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - weekday * 24 * 60 * 60 * 1000);
}

function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function startOfNextDay(date: Date): Date {
  return new Date(startOfDay(date).getTime() + 24 * 60 * 60 * 1000);
}

function startOfNextWeek(date: Date): Date {
  return new Date(startOfWeek(date).getTime() + 7 * 24 * 60 * 60 * 1000);
}

function sameDay(stored: Date | null, now: Date): boolean {
  return stored !== null && stored.getTime() === startOfDay(now).getTime();
}

function sameWeek(stored: Date | null, now: Date): boolean {
  return stored !== null && stored.getTime() === startOfWeek(now).getTime();
}
