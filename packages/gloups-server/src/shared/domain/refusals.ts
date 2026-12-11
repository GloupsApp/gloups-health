import { Schema } from 'effect';

export class QuotaExhausted extends Schema.TaggedError<QuotaExhausted, { readonly brand: unique symbol }>()(
  'QuotaExhausted',
  { resetsAt: Schema.Date },
) {}

/**
 * The whole household, or the whole test flight, in one day. Per-person quotas
 * cap what one person costs; this caps what the bill can be, whatever the
 * number of people holding a phone.
 */
export class HouseFull extends Schema.TaggedError<HouseFull, { readonly brand: unique symbol }>()(
  'HouseFull',
  { resetsAt: Schema.Date },
) {}

export class AccountGone extends Schema.TaggedError<AccountGone, { readonly brand: unique symbol }>()(
  'AccountGone',
  {},
) {}

/** The model refused for a reason the person can understand, or at least wait out. */
export class AiUnavailable extends Schema.TaggedError<AiUnavailable, { readonly brand: unique symbol }>()(
  'AiUnavailable',
  { code: Schema.Literals(['ai_rate_limited', 'ai_credential_invalid', 'ai_overloaded']) },
) {}

/** Something broke that nobody can act on: a bug or an outage, never the person's doing. */
export class UnexpectedFailure extends Schema.TaggedError<UnexpectedFailure, { readonly brand: unique symbol }>()(
  'UnexpectedFailure',
  { cause: Schema.Unknown },
) {}

/** Why another context could not do what was asked, whichever one was asked. */
export type Upstream = AccountGone | AiUnavailable | HouseFull | QuotaExhausted | UnexpectedFailure;

const isRefusal = Schema.is(Schema.Union([AccountGone, AiUnavailable, HouseFull, QuotaExhausted]));

export function asUpstream(error: Error): Upstream {
  return isRefusal(error) ? error : UnexpectedFailure.make({ cause: error });
}
