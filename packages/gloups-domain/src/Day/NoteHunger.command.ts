import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { HungerLevel } from '../rules/day.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';

export class HungerNoted extends Domain.Event('HungerNoted', { level: HungerLevel }) {}

/** Says how the day was to live. The last answer stands. */
export class NoteHunger extends Domain.Command('NoteHunger', {
  middleware: [Session, Throttle],
  input: { day: DayId, level: HungerLevel },
  events: [HungerNoted],
  rejects: [NotYours],
}) {}
