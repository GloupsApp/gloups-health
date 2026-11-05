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
