import { Effect } from 'effect';
import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '../../http/errors';
import type { QuotaState } from '../../shared/domain/quota';
import { UserId } from '../../shared/domain/user-id';
import type { Quota } from '../application/quota';
import type { AccountGone, HouseFull, QuotaExhausted } from '../domain/errors';

export type { QuotaState };

export class QuotaExhaustedException extends ForbiddenException {
  constructor(public readonly resetsAt: Date) {
    super({ code: 'quota_exhausted', resetsAt: resetsAt.toISOString() });
  }
}

/** Reported as a busy server rather than as a spent quota, since nobody can buy their way past it. */
export class HouseFullException extends ServiceUnavailableException {
  constructor(resetsAt: Date) {
    super({ code: 'house_full', resetsAt: resetsAt.toISOString() });
  }
}

function httpFailure(error: AccountGone | HouseFull | QuotaExhausted) {
  if (error._tag === 'AccountGone') return new UnauthorizedException('user_no_longer_exists');
  return error._tag === 'HouseFull'
    ? new HouseFullException(error.resetsAt)
    : new QuotaExhaustedException(error.resetsAt);
}

/** The shape callers outside Account still use: HTTP failures, plain ids, and a default clock. */
export function quotaService(quota: Quota['Service']) {
  const id = (userId: string) => UserId.make(userId);
  return {
    peek: (userId: string, now: Date = new Date()) =>
      quota.peek(id(userId), now).pipe(Effect.mapError(httpFailure)),
    consume: (userId: string, now: Date = new Date()) =>
      quota.consume(id(userId), now).pipe(Effect.mapError(httpFailure)),
    release: (userId: string, now: Date = new Date()) => quota.release(id(userId), now),
    peekCoach: (userId: string, now: Date = new Date()) =>
      quota.peekCoach(id(userId), now).pipe(Effect.mapError(httpFailure)),
    consumeCoach: (userId: string, now: Date = new Date()) =>
      quota.consumeCoach(id(userId), now).pipe(Effect.mapError(httpFailure)),
    releaseCoach: (userId: string, now: Date = new Date()) => quota.releaseCoach(id(userId), now),
  };
}

export type QuotaService = ReturnType<typeof quotaService>;
