import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Option from 'effect/Option';

import type { CoachMeal } from '../Ai/CoachActions.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { photosFor, unreadOf } from '../Day/Day.state.ts';
import { MealLogged } from '../Day/LogMeal.command.ts';
import { isStill, lineAfter, linesOf, newMeal } from '../Day/Meal.ts';
import { MealNotFound } from '../Day/MealNotFound.rejection.ts';
import { MealCorrected } from '../Day/RecordEstimate.command.ts';
import { MealRemoved } from '../Day/RemoveMeal.command.ts';
import { type Meal, totalsOf } from '../rules/meal.ts';
import { CoachTurn } from './CoachTurn.aggregate.ts';
import { isWriting } from './CoachTurn.state.ts';
import { KeepCoachGesture, MealChanged, MealTouched } from './KeepCoachGesture.command.ts';
import { coachMealId } from './Turn.id.ts';
import { TurnClosed } from './TurnClosed.rejection.ts';

function touched(meal: Pick<Meal, 'id' | 'title' | 'items' | 'spread'>, action: CoachMeal['action']): CoachMeal {
  return { id: meal.id, title: meal.title, totalKcal: totalsOf(meal).totalKcal, action };
}

/** What the coach did is on the day and on its turn, or on neither. */
export class KeepingCoachGesture extends Domain.Decision(KeepCoachGesture, {
  reads: { turn: CoachTurn, day: Day },
  keyOf: ({ day, turn }) => ({ turn, day }),
  decide: ({ day, turn }, { attempt, callId, gesture, turn: id }) => {
    const { state } = turn;
    if (state._tag !== 'Open' || !isWriting({ turn: state, attempt })) return TurnClosed.make();
    // Made already: the same gesture asked for again.
    if (Arr.some(state.touched, (one) => one.callId === callId)) return [];
    const note = (meal: CoachMeal) => turn.record(MealTouched.make({ callId, meal }));

    if (gesture._tag === 'Log') {
      const { _tag, items, ...said } = gesture;
      const mealId = coachMealId(id, state.touched.length);
      const meal = newMeal({ ...said, id: mealId, source: 'text', photos: [], foods: items });
      return [day.record(MealLogged.make({ meal })), note(touched(meal, 'logged'))];
    }

    const { mealId } = gesture;
    const meal = Option.getOrNull(Arr.findFirst(day.state.meals, (one) => one.id === mealId));
    if (meal === null) return MealNotFound.make();
    if (gesture._tag === 'Remove') {
      const photos = photosFor({ day: day.state, mealId });
      const unread = unreadOf({ day: day.state, mealId });
      return [day.record(MealRemoved.make({ mealId, photos, unread })), note(touched(meal, 'removed'))];
    }
    if (!isStill({ meal, read: gesture.corrects })) return MealChanged.make();
    const { mealType, spread, title, words } = gesture;
    const lines = { meal, foods: gesture.items };
    const items = linesOf(lines);
    const nextLine = lineAfter(lines);
    return [
      day.record(MealCorrected.make({ mealId, readingId: null, words, title, mealType, spread, items, nextLine })),
      note(touched({ id: mealId, title, items, spread }, 'fixed')),
    ];
  },
}) {}
