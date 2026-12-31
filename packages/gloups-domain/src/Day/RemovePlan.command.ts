import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { MealType } from '../rules/meal.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { DishInput } from './limits.ts';

export class PlanRemoved extends Domain.Event('PlanRemoved', { mealType: MealType }) {}

/** Takes a plan off the day. One already gone is the outcome wanted, and another dish there since stays. */
export class RemovePlan extends Domain.Command('RemovePlan', {
  middleware: [Session, Throttle],
  input: { day: DayId, mealType: MealType, dish: DishInput },
  events: [PlanRemoved],
  rejects: [NotYours],
}) {}
