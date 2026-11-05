import { Schema } from 'effect';

export { AccountGone, HouseFull, QuotaExhausted } from '../../shared/domain/refusals';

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
