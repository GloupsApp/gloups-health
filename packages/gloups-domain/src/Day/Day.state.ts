import * as Arr from 'effect/Array';
import * as Schema from 'effect/Schema';

import { HungerLevel } from '../rules/day.ts';
import { MealType } from '../rules/meal.ts';
import { PlannedMeal } from '../rules/planned.ts';
import type { FoodsAdded } from './AddFoods.command.ts';
import type { EstimateAsked } from './AskEstimate.command.ts';
import type { CookingConfirmed } from './ConfirmCooking.command.ts';
import type { MealItemConfirmed } from './ConfirmMealItem.command.ts';
import type { ReadingDismissed } from './DismissReading.command.ts';
import type { PlanEaten } from './EatPlanned.command.ts';
import type { MealEdited } from './EditMeal.command.ts';
import type { EstimateFailed } from './FailEstimate.command.ts';
import type { MealLogged } from './LogMeal.command.ts';
import { type DayLine, DayMeal, isNamed } from './Meal.ts';
import type { MealMovedAway } from './MoveMeal.command.ts';
import type { FastNoted } from './NoteFast.command.ts';
import type { HungerNoted } from './NoteHunger.command.ts';
import type { MealPlanned } from './PlanMeal.command.ts';
import { photosOf, Reading } from './Reading.ts';
import type { MealCorrected } from './RecordEstimate.command.ts';
import type { MealRemoved } from './RemoveMeal.command.ts';
import type { MealItemRemoved } from './RemoveMealItem.command.ts';
import type { PlanRemoved } from './RemovePlan.command.ts';
import type { MealRescaled } from './RescaleMeal.command.ts';
import type { MealItemResized } from './ResizeMealItem.command.ts';
import type { ReadingRestarted } from './RestartReading.command.ts';
import type { EatenShareSet } from './SetEatenShare.command.ts';
import type { MealSplit } from './SplitMeal.command.ts';
import type { FoodSpotted } from './SpotFood.command.ts';
import type { MealItemSwapped } from './SwapMealItem.command.ts';

/**
 * What one day holds. The aggregate decides on it and `DaySheet` shows it, so it
 * has one shape, which `daySummary` reads as it is. Lists and not records: the
 * prover sees into a list.
 */
export const DayState = Schema.Struct({
  meals: Schema.Array(DayMeal),
  /** The plates still being read, and those that could not be. */
  reading: Schema.Array(Reading),
  /** At most one a moment. */
  plans: Schema.Array(PlannedMeal),
  hunger: Schema.NullOr(HungerLevel),
  /** The meals said to have been skipped, a fast rather than a gap. */
  fasted: Schema.Array(MealType),
});
export type DayState = typeof DayState.Type;

export const emptyDay: DayState = { meals: [], reading: [], plans: [], hunger: null, fasted: [] };

interface MealOnDay {
  readonly day: DayState;
  readonly mealId: string;
}

export function holdsMeal({ day, mealId }: MealOnDay): boolean {
  return Arr.some(day.meals, (meal) => meal.id === mealId);
}

/** Whether the meal is there, or being read. */
export function knowsMeal({ day, mealId }: MealOnDay): boolean {
  return holdsMeal({ day, mealId }) || Arr.some(day.reading, (one) => one.mealId === mealId);
}

/** The photos of a plate that is no meal yet. */
function platePhotos({ day, mealId }: MealOnDay): string[] {
  return Arr.flatMap(day.reading, (one) => (one.mealId === mealId ? photosOf(one.aim) : []));
}

/** The photos of a meal and of the plate it is still being read from, after those just sent for it. */
export function photosFor({ day, mealId, sent = [] }: MealOnDay & { readonly sent?: readonly string[] }): string[] {
  const kept = Arr.flatMap(day.meals, (meal) => (meal.id === mealId ? meal.photos : []));
  return Arr.dedupe([...sent, ...kept, ...platePhotos({ day, mealId })]);
}

/** The photos of the plate that nothing shows once it is asked for again from others. */
export function photosGivenUp({ day, kept, mealId }: MealOnDay & { readonly kept: readonly string[] }): string[] {
  return Arr.difference(platePhotos({ day, mealId }), kept);
}

/** The readings a meal takes with it when it goes, if they were stopped before any food came. */
export function unreadOf({ day, mealId }: MealOnDay): string[] {
  const stopped = Arr.filter(
    day.reading,
    (one) => one.mealId === mealId && one.failed === null && one.foods.length === 0,
  );
  return Arr.map(stopped, (one) => one.id);
}

/** The meal a plan became, unless it is the one just removed: the plan is then to be eaten again. */
export function stillMade(input: { readonly plan: PlannedMeal; readonly mealId: string }): string | null {
  return input.plan.doneMealId === input.mealId ? null : input.plan.doneMealId;
}

function onMeal(day: DayState, mealId: string, change: (meal: DayMeal) => DayMeal): DayState {
  return { ...day, meals: Arr.map(day.meals, (meal) => (meal.id === mealId ? change(meal) : meal)) };
}

function onReading(day: DayState, readingId: string, change: (reading: Reading) => Reading): DayState {
  return { ...day, reading: Arr.map(day.reading, (one) => (one.id === readingId ? change(one) : one)) };
}

function withoutReading(day: DayState, readingId: string | null): DayState {
  return readingId === null ? day : { ...day, reading: Arr.filter(day.reading, (one) => one.id !== readingId) };
}

function withoutMeal(day: DayState, mealId: string): DayState {
  return {
    ...day,
    meals: Arr.filter(day.meals, (meal) => meal.id !== mealId),
    reading: Arr.filter(day.reading, (one) => one.mealId !== mealId),
  };
}

/** The meal in place of any of that name, and of the plate it was read from. */
function withMeal(day: DayState, logged: DayMeal): DayState {
  const left = withoutMeal(day, logged.id);
  return { ...left, meals: [...left.meals, logged] };
}

function withLine(
  day: DayState,
  { item, itemId, mealId }: { readonly mealId: string; readonly itemId: string; readonly item: DayLine },
): DayState {
  return onMeal(day, mealId, (meal) => ({
    ...meal,
    items: Arr.map(meal.items, (line) => (line.id === itemId ? item : line)),
  }));
}

/** One fold for the aggregate, its view, and the phone that predicts it. */
export const foldDay = {
  MealLogged: (day: DayState, { meal }: MealLogged): DayState => withMeal(day, meal),
  MealEdited: (day: DayState, { eatenAt, mealId, mealType, title }: MealEdited): DayState =>
    onMeal(day, mealId, (meal) => ({ ...meal, title, mealType, eatenAt })),
  MealRemoved: (day: DayState, { mealId }: MealRemoved): DayState => ({
    ...withoutMeal(day, mealId),
    plans: Arr.map(day.plans, (plan) => ({ ...plan, doneMealId: stillMade({ plan, mealId }) })),
  }),
  MealMovedAway: (day: DayState, { mealId }: MealMovedAway): DayState => withoutMeal(day, mealId),
  FoodsAdded: (day: DayState, { items, mealId, nextLine, readingId }: FoodsAdded): DayState =>
    onMeal(withoutReading(day, readingId), mealId, (meal) => ({
      ...meal,
      items: [...meal.items, ...items],
      nextLine,
    })),
  MealItemResized: (day: DayState, resized: MealItemResized): DayState => withLine(day, resized),
  MealItemSwapped: (day: DayState, swapped: MealItemSwapped): DayState => withLine(day, swapped),
  MealItemConfirmed: (day: DayState, { itemId, mealId }: MealItemConfirmed): DayState =>
    onMeal(day, mealId, (meal) => ({
      ...meal,
      items: Arr.map(meal.items, (line) => (line.id === itemId ? { ...line, confidence: 1 } : line)),
    })),
  MealItemRemoved: (day: DayState, { itemId, mealId }: MealItemRemoved): DayState =>
    onMeal(day, mealId, (meal) => ({ ...meal, items: Arr.filter(meal.items, (line) => line.id !== itemId) })),
  MealSplit: (day: DayState, { itemIds, meal: made, mealId }: MealSplit): DayState => {
    const left = onMeal(day, mealId, (meal) => ({
      ...meal,
      items: Arr.filter(meal.items, (line) => !isNamed({ itemId: line.id, itemIds })),
    }));
    return { ...left, meals: [...left.meals, made] };
  },
  MealRescaled: (day: DayState, { items, mealId, scaleFactor }: MealRescaled): DayState =>
    onMeal(day, mealId, (meal) => ({ ...meal, scaleFactor, items })),
  EatenShareSet: (day: DayState, { eatenShare, items, mealId }: EatenShareSet): DayState =>
    onMeal(day, mealId, (meal) => ({ ...meal, eatenShare, items })),
  CookingConfirmed: (day: DayState, { fat, mealId }: CookingConfirmed): DayState =>
    onMeal(day, mealId, (meal) => ({
      ...meal,
      items: fat
        ? Arr.map(meal.items, (line) => ({ ...line, hidden: false }))
        : Arr.filter(meal.items, (line) => !line.hidden),
    })),
  MealCorrected: (day: DayState, corrected: MealCorrected): DayState =>
    onMeal(withoutReading(day, corrected.readingId), corrected.mealId, (meal) => ({
      ...meal,
      title: corrected.title,
      mealType: corrected.mealType,
      spread: corrected.spread,
      items: corrected.items,
      nextLine: corrected.nextLine,
    })),
  EstimateAsked: (day: DayState, { aim, eatenAt, mealId, readingId }: EstimateAsked): DayState => ({
    ...day,
    reading: [
      // Asked again: this one takes the place of the one that failed.
      ...Arr.filter(
        day.reading,
        (one) => one.failed === null || one.mealId !== mealId || one.aim._tag !== aim._tag,
      ),
      { id: readingId, mealId, aim, eatenAt, attempt: 0, foods: [], failed: null },
    ],
  }),
  ReadingRestarted: (day: DayState, { attempt, readingId }: ReadingRestarted): DayState =>
    onReading(day, readingId, (one) => ({ ...one, attempt, foods: [] })),
  FoodSpotted: (day: DayState, { food, readingId }: FoodSpotted): DayState =>
    onReading(day, readingId, (one) => ({ ...one, foods: [...one.foods, food] })),
  EstimateFailed: (day: DayState, { readingId, reason }: EstimateFailed): DayState =>
    onReading(day, readingId, (one) => ({ ...one, failed: reason })),
  ReadingDismissed: (day: DayState, { readingId }: ReadingDismissed): DayState => withoutReading(day, readingId),
  HungerNoted: (day: DayState, { level }: HungerNoted): DayState => ({ ...day, hunger: level }),
  FastNoted: (day: DayState, { fasted, mealType }: FastNoted): DayState => {
    const others = Arr.filter(day.fasted, (one) => one !== mealType);
    return { ...day, fasted: fasted ? [...others, mealType] : others };
  },
  MealPlanned: (day: DayState, { plan }: MealPlanned): DayState => ({
    ...day,
    plans: [...Arr.filter(day.plans, (one) => one.mealType !== plan.mealType), plan],
  }),
  PlanRemoved: (day: DayState, { mealType }: PlanRemoved): DayState => ({
    ...day,
    plans: Arr.filter(day.plans, (one) => one.mealType !== mealType),
  }),
  PlanEaten: (day: DayState, { mealId, mealType }: PlanEaten): DayState => ({
    ...day,
    plans: Arr.map(day.plans, (one) => (one.mealType === mealType ? { ...one, doneMealId: mealId } : one)),
  }),
};
