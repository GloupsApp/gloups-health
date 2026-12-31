import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { PersonId } from '../Person.id.ts';
import { Instant } from '../rules/calendar.ts';

export class PlanStarted extends Domain.Event('PlanStarted', {
  product: Schema.String,
  /** Null when the store gives no end date. */
  paidUntil: Schema.NullOr(Instant),
  /** When the store saw it happen. */
  saidAt: Instant,
}) {}

export class PlanEnded extends Domain.Event('PlanEnded', { saidAt: Instant }) {}

/**
 * What the store says of a subscription. Only the server sends it, under the
 * store's own event id. No event recorded means it changed nothing.
 */
export class RecordStoreEvent extends Domain.Command('RecordStoreEvent', {
  input: {
    person: PersonId,
    /** As the store names it: most types change no plan. */
    type: Schema.String,
    product: Schema.NullOr(Schema.String),
    paidUntil: Schema.NullOr(Instant),
    saidAt: Instant,
  },
  events: [PlanStarted, PlanEnded],
}) {}
