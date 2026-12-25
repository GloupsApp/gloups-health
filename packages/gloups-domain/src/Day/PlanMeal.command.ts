import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { MealType } from '../rules/meal.ts';
import { PlannedMeal } from '../rules/planned.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { PlanInput } from './limits.ts';

export class MealPlanned extends Domain.Event('MealPlanned', { plan: PlannedMeal }) {}

/** Plans a meal. A day holds one a moment: a second dinner takes the place of the first. */
export class PlanMeal extends Domain.Command('PlanMeal', {
  middleware: [Session, Throttle],
  input: { day: DayId, mealType: MealType, plan: PlanInput },
  events: [MealPlanned],
  rejects: [NotYours],
}) {}
