import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { TimeZone } from '../rules/calendar.ts';
import { Profile } from '../rules/profile.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { WeighedIn } from './WeighIn.command.ts';

export class ProfileSaved extends Domain.Event('ProfileSaved', { profile: Profile }) {}

/** A goal the app will not compute a deficit for. */
export class GoalRefused extends Domain.Rejection(
  'GoalRefused',
  { reason: Schema.Literals(['underweight', 'expecting']) },
  { httpApiStatus: 400 },
) {}

/** The formulas were fitted on adults, and the app is for them alone. */
export class NotAnAdult extends Domain.Rejection('NotAnAdult', {}, { httpApiStatus: 400 }) {}

/** Something was left out that nothing says yet: a first profile says everything. */
export class ProfileIncomplete extends Domain.Rejection('ProfileIncomplete', {}, { httpApiStatus: 400 }) {}

const Kg = Schema.Finite.check(Schema.isBetween({ minimum: 30, maximum: 400 }));

/** What a person can say of themselves, each part apart. */
const Said = Schema.Struct({
  ...Profile.fields,
  birthYear: Profile.fields.birthYear.check(Schema.isGreaterThanOrEqualTo(1920)),
  heightCm: Schema.Int.check(Schema.isBetween({ minimum: 100, maximum: 250 })),
  weightKg: Kg,
  rateKgPerWeek: Profile.fields.rateKgPerWeek.check(Schema.isBetween({ minimum: 0, maximum: 1.5 })),
  targetWeightKg: Schema.NullOr(Kg),
  timeZone: TimeZone,
  /** At least one of the three is always eaten. */
  skippedMoments: Schema.Array(Schema.Literals(['breakfast', 'lunch', 'dinner'])).check(Schema.isMaxLength(2)),
});

/**
 * Says who the person is and where they want to go: everything the first time,
 * then what they change and nothing more. A phone that has not caught up would
 * otherwise put back what another said since, an old weight as a reading made
 * now. A weight that differs from the last one is a reading.
 */
export class SaveProfile extends Domain.Command('SaveProfile', {
  middleware: [Session, Throttle],
  input: { person: PersonId, profile: Said.mapFields(Struct.map(Schema.optionalKey)) },
  events: [ProfileSaved, WeighedIn],
  rejects: [NotYours, GoalRefused, NotAnAdult, ProfileIncomplete],
}) {}
