import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { mustOwn } from '../owned.ts';
import { foodFromPlan } from '../rules/planned.ts';
import { Day } from './Day.aggregate.ts';
import { overtaken } from './Day.decide.ts';
import { isDayId } from './Day.id.ts';
import { holdsMeal, photosFor } from './Day.state.ts';
import { EatPlanned, PlanEaten, PlanNotFound } from './EatPlanned.command.ts';
import { MealLogged } from './LogMeal.command.ts';
import { newMeal } from './Meal.ts';

/** The plan is marked eaten in the same step as its meal is logged, so it makes one meal. */
export class EatingPlanned extends Domain.Decision(EatPlanned, {
  reads: { from: Day, to: Day },
  keyOf: ({ from, to }) => ({ from, to }),
  transitions: {
    TheMealIsThere: ({ after, command, events }) =>
      events.length === 0 || holdsMeal({ day: after.to, mealId: command.mealId }),
  },
  decide: Effect.fn(function* ({ from, to }, { eatenAt, mealId, mealType, ...command }) {
    yield* mustOwn(command.from, isDayId);
    yield* mustOwn(command.to, isDayId);
    const plan = Option.getOrNull(Arr.findFirst(from.state.plans, (one) => one.mealType === mealType));
    if (plan === null) return yield* PlanNotFound.make();
    if (plan.doneMealId !== null) return [];
    const eaten = from.record(PlanEaten.make({ mealType, mealId }));
    if (holdsMeal({ day: to.state, mealId })) return [eaten];
    const meal = newMeal({
      id: mealId,
      eatenAt,
      mealType,
      source: 'manual',
      title: plan.title,
      spread: 0,
      model: null,
      scale: null,
      photos: photosFor({ day: to.state, mealId }),
      foods: [foodFromPlan(plan)],
    });
    return [
      eaten,
      ...Arr.map(overtaken({ day: to.state, mealId }), (event) => to.record(event)),
      to.record(MealLogged.make({ meal })),
    ];
  }),
}) {}
