import { Schema } from 'effect';

export { AccountGone, HouseFull, QuotaExhausted } from '../../shared/domain/refusals';

/** The token opens no session: never issued, signed out, expired, or its account deleted. */
export class InvalidSession extends Schema.TaggedError<InvalidSession, { readonly brand: unique symbol }>()(
  'InvalidSession',
  {},
) {}

/** A goal the app will not compute a deficit for. */
export class GoalRefused extends Schema.TaggedError<GoalRefused, { readonly brand: unique symbol }>()(
  'GoalRefused',
  { reason: Schema.Literals(['underweight', 'expecting']) },
) {}
