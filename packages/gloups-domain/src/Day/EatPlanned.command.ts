import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { GivenInstant } from '../rules/calendar.ts';
import { MealType } from '../rules/meal.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { ReadingDismissed } from './DismissReading.command.ts';
import { DishInput, Id } from './limits.ts';
import { MealLogged } from './LogMeal.command.ts';

/** That dish is not planned for that moment, or no longer: another phone put another in its place. */
export class PlanNotFound extends Domain.Rejection('PlanNotFound', {}, { httpApiStatus: 404 }) {}

export class PlanEaten extends Domain.Event('PlanEaten', { mealType: MealType, mealId: Schema.String }) {}

/**
 * The plan became a meal, on its own day or another. Said twice, the first meal
 * stands: the plan names it in `doneMealId`, for as long as that plan is there.
 */
export class EatPlanned extends Domain.Command('EatPlanned', {
  middleware: [Session, Throttle],
  input: {
    /** The day it was planned for. */
    from: DayId,
    /** The day it was eaten. */
    to: DayId,
    mealType: MealType,
    dish: DishInput,
    mealId: Id,
    eatenAt: GivenInstant,
  },
  events: [PlanEaten, MealLogged, ReadingDismissed],
  rejects: [NotYours, PlanNotFound],
}) {}
