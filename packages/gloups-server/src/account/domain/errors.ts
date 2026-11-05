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

export class InvalidRefreshToken extends Schema.TaggedError<
  InvalidRefreshToken,
  { readonly brand: unique symbol }
>()('InvalidRefreshToken', {}) {}

export class InvalidAccessToken extends Schema.TaggedError<
  InvalidAccessToken,
  { readonly brand: unique symbol }
>()('InvalidAccessToken', {}) {}

export class InvalidRecoveryCode extends Schema.TaggedError<
  InvalidRecoveryCode,
  { readonly brand: unique symbol }
>()('InvalidRecoveryCode', {}) {}

/** The phone already holds a history of its own, which recovery would destroy. */
export class InstallationInUse extends Schema.TaggedError<
  InstallationInUse,
  { readonly brand: unique symbol }
>()('InstallationInUse', {}) {}

/** A goal the app will not compute a deficit for. */
export class GoalRefused extends Schema.TaggedError<GoalRefused, { readonly brand: unique symbol }>()(
  'GoalRefused',
  { reason: Schema.Literals(['underweight', 'expecting']) },
) {}
