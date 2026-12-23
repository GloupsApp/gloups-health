import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';

import { dateOf } from '../Day/Day.id.ts';
import { DaySheet } from '../Day/DaySheet.view.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { ownedView } from '../owned.ts';
import { PlannedMeal } from '../rules/planned.ts';
import { Session } from '../Session.middleware.ts';
import { isWeekId, WeekId, weekOfDay } from './Week.id.ts';

export const PlannedDay = Schema.Struct({ date: Schema.String, plans: Schema.Array(PlannedMeal) });
export type PlannedDay = typeof PlannedDay.Type;

const byDate = Order.mapInput(Order.String, (day: PlannedDay) => day.date);

/** What is planned from a Monday to its Sunday, in order, the days with nothing planned left out. */
export class WeekPlan extends Domain.View('WeekPlan', {
  from: [DaySheet],
  key: WeekId,
  keyOf: {
    DaySheet: ({ source }) => weekOfDay(source.id),
    // It changes no plan, and a view keeps every input it is given.
    FoodSpotted: () => undefined,
  },
  middleware: [Session],
  rejects: [NotYours],
  state: Schema.Struct({ days: Schema.Array(PlannedDay) }),
  initial: { days: [] },
  evolve: {
    DaySheet: ({ days }, _, { source, state }) => {
      const date = dateOf(source.id);
      const plans = state?.plans ?? [];
      const others = Arr.filter(days, (day) => day.date !== date);
      return { days: plans.length === 0 ? others : Arr.sort([...others, { date, plans }], byDate) };
    },
  },
  // Nothing listens to it: an event passed on would be kept with the whole week.
  events: [],
}) {}

export const WeekPlanLive = WeekPlan.toLayer(ownedView(isWeekId));
