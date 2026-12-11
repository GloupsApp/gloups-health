import { Effect } from 'effect';
import type { Upstream } from '../shared/domain/refusals';
import { Forbidden, Unauthorized, Unavailable } from './errors';

/** The one place a refusal from another context takes on an HTTP shape. */
export function refuseUpstream(cause: Upstream): Effect.Effect<never, Forbidden | Unauthorized | Unavailable> {
  switch (cause._tag) {
    case 'AccountGone':
      return Effect.fail(Unauthorized.make({ message: 'user_no_longer_exists' }));
    case 'AiUnavailable':
      return Effect.fail(Unavailable.make({ code: cause.code }));
    case 'HouseFull':
      return Effect.fail(Unavailable.make({ code: 'house_full', resetsAt: cause.resetsAt.toISOString() }));
    case 'QuotaExhausted':
      return Effect.fail(Forbidden.make({ code: 'quota_exhausted', resetsAt: cause.resetsAt.toISOString() }));
    case 'UnexpectedFailure':
      return Effect.die(cause.cause);
  }
}
