import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { ownedView } from '../owned.ts';
import { Session } from '../Session.middleware.ts';
import { Day } from './Day.aggregate.ts';
import { isDayId } from './Day.id.ts';
import { DayState, emptyDay, foldDay } from './Day.state.ts';

/** One day as its owner reads it, down to the foods as they are recognised. */
export class DaySheet extends Domain.View(
  'DaySheet',
  {
    from: [Day],
    key: Day,
    middleware: [Session],
    rejects: [NotYours],
    state: DayState,
    initial: emptyDay,
    evolve: foldDay,
  },
  { description: "One day of the person's food log: every meal, food by food, and what is planned." },
) {}

export const DaySheetLive = DaySheet.toLayer(ownedView(isDayId));
