import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { TimeZone } from '../rules/calendar.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { ProfileSaved } from './SaveProfile.command.ts';

/**
 * Says which clock the person lives by now. The phone sends it by itself when
 * they travel: their days, what the coach reads as today and what an agent logs
 * follow it. Nothing before a first profile, which says it too.
 */
export class SetTimeZone extends Domain.Command('SetTimeZone', {
  middleware: [Session, Throttle],
  input: { person: PersonId, timeZone: TimeZone },
  events: [ProfileSaved],
  rejects: [NotYours],
}) {}
