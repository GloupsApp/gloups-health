import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { ActivityDay } from '../rules/body.ts';
import { GivenInstant, Instant, IsoDate } from '../rules/calendar.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { Kg } from './WeighIn.command.ts';

/** What the phone's health store said that was not known yet. */
export class HealthSynced extends Domain.Event('HealthSynced', {
  activity: Schema.Array(ActivityDay),
  weights: Schema.Array(Schema.Struct({ at: Instant, kg: Schema.Finite })),
}) {}

/**
 * Sends what the phone's health store holds: the server cannot read it. Days
 * and readings that are known already, and those the person has the last word
 * on, change nothing.
 */
export class SyncHealth extends Domain.Command('SyncHealth', {
  middleware: [Session, Throttle],
  input: {
    person: PersonId,
    activity: Schema.Array(
      Schema.Struct({
        date: IsoDate,
        activeKcal: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 20_000 })),
        steps: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 200_000 })),
      }),
    ).check(Schema.isMaxLength(90)),
    /** Two years of daily readings, what the phone sends on its first sync. */
    weights: Schema.Array(Schema.Struct({ at: GivenInstant, kg: Kg })).check(Schema.isMaxLength(800)),
  },
  events: [HealthSynced],
  rejects: [NotYours],
  /** What was new or had changed. */
  reply: { daysWritten: Schema.Int, weightsWritten: Schema.Int },
}) {}
