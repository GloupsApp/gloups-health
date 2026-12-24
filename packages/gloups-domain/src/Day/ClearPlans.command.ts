import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { PlanRemoved } from './RemovePlan.command.ts';

/** Takes every plan off the day but those already eaten. */
export class ClearPlans extends Domain.Command('ClearPlans', {
  middleware: [Session, Throttle],
  input: { day: DayId },
  events: [PlanRemoved],
  rejects: [NotYours],
}) {}
