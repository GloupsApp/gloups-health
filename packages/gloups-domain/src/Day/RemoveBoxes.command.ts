import * as Domain from '@alchemy.run/domain';

import { DayId } from './Day.id.ts';
import { Id } from './limits.ts';
import { PlanRemoved } from './RemovePlan.command.ts';

/** Takes the uneaten boxes of a cooking session off the day. Only the server sends it. */
export class RemoveBoxes extends Domain.Command('RemoveBoxes', {
  input: { day: DayId, batchId: Id },
  events: [PlanRemoved],
}) {}
