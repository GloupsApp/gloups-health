import * as Cause from 'effect/Cause';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';

/** What a failed send says of its entry, and of those behind it. */
export type Verdict =
  /** Nobody answered, or nobody is signed in: everything waits. */
  | { readonly _tag: 'Away' }
  /** The server asks for calm: everything waits a minute. */
  | { readonly _tag: 'Busy' }
  /** Nothing is left on the free plan until then. The others go on. */
  | { readonly _tag: 'Later'; readonly until: number }
  /** The server broke on this one, or could not tell what it was. It is tried again, a few times. */
  | { readonly _tag: 'Broken' }
  /** The same answer would come every time. */
  | { readonly _tag: 'Refused'; readonly reason: string };

/** What was sent does not fit, whoever looks at it. */
const UNFIT = new Set([400, 413, 415, 422]);

/**
 * The status of an answer that was no answer of the Api. Any other 4xx says
 * something of the server, such as a release half way, and must not cost
 * anyone their meals: it is broken, not a refusal.
 */
function ofStatus(status: number): Verdict {
  if (status === 401 || status === 408 || status === 425 || status >= 502) return { _tag: 'Away' };
  if (status === 429) return { _tag: 'Busy' };
  return UNFIT.has(status) ? { _tag: 'Refused', reason: 'Unfit' } : { _tag: 'Broken' };
}

/** The status of an answer that was refused for it. The domain's client wraps the reason once more. */
function statusOf(reason: unknown): number | null {
  if (Predicate.hasProperty(reason, 'cause') && Predicate.hasProperty(reason, 'kind')) return statusOf(reason.cause);
  if (!Predicate.hasProperty(reason, 'response') || !Predicate.hasProperty(reason.response, 'status')) return null;
  const { status } = reason.response;
  return Predicate.isNumber(status) && status >= 400 ? status : null;
}

function ofError(error: unknown): Verdict {
  if (!Predicate.hasProperty(error, '_tag')) return { _tag: 'Broken' };
  switch (error._tag) {
    case 'Unauthorized':
    case 'SignedOut':
    case 'TimeoutError':
    // A yes that is not in our words: a wall in front of the server answered.
    case 'SchemaError':
      return { _tag: 'Away' };
    case 'Throttled':
    case 'TooManyRequests':
      return { _tag: 'Busy' };
    case 'PhotoUnreadable':
      return { _tag: 'Broken' };
    case 'QuotaExhausted':
      return { _tag: 'Later', until: Predicate.hasProperty(error, 'resetsAt') ? Number(error.resetsAt) : 0 };
    case 'RpcClientError':
    case 'HttpClientError': {
      const status = Predicate.hasProperty(error, 'reason') ? statusOf(error.reason) : null;
      return status === null ? { _tag: 'Away' } : ofStatus(status);
    }
    default:
      return { _tag: 'Refused', reason: String(error._tag) };
  }
}

/** A defect is the server's own: it breaks on the entry. */
export function verdictOf(cause: Cause.Cause<unknown>): Verdict {
  // Cut on this side: the phone closed the connection.
  if (Cause.hasInterruptsOnly(cause)) return { _tag: 'Away' };
  return cause.pipe(
    Cause.findErrorOption,
    Option.match({ onNone: () => ({ _tag: 'Broken' }), onSome: ofError }),
  );
}
