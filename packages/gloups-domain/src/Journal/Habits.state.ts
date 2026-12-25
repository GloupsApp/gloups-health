import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';

import type { FoodsAdded } from '../Day/AddFoods.command.ts';
import type { CookingConfirmed } from '../Day/ConfirmCooking.command.ts';
import { dateOf } from '../Day/Day.id.ts';
import { type DayState, emptyDay, foldDay } from '../Day/Day.state.ts';
import type { MealEdited } from '../Day/EditMeal.command.ts';
import type { MealLogged } from '../Day/LogMeal.command.ts';
import { DayMeal, type Said } from '../Day/Meal.ts';
import type { MealMovedAway } from '../Day/MoveMeal.command.ts';
import type { MealCorrected } from '../Day/RecordEstimate.command.ts';
import type { MealRemoved } from '../Day/RemoveMeal.command.ts';
import type { MealItemRemoved } from '../Day/RemoveMealItem.command.ts';
import type { MealRescaled } from '../Day/RescaleMeal.command.ts';
import type { MealItemResized } from '../Day/ResizeMealItem.command.ts';
import type { EatenShareSet } from '../Day/SetEatenShare.command.ts';
import type { MealSplit } from '../Day/SplitMeal.command.ts';
import type { MealItemSwapped } from '../Day/SwapMealItem.command.ts';
import { Instant } from '../rules/calendar.ts';
import { COUNTED_CONFIDENCE, removalCorrection, swapCorrection } from '../rules/meal.ts';
import { PortionFix } from '../rules/portions.ts';

/** Enough to cover a season of routine without dragging the whole journal in. */
const LATEST_MEALS = 120;
/** Enough fixes to see a pattern without dragging in a habit long abandoned. */
export const LATEST_FIXES = 60;
const LATEST_CORRECTIONS = 5;

/**
 * A meal and the day it is on, with all a repeat copies, so that it works
 * without a network: a food the model was not sure of comes with what it could
 * have been. Its photos are left on the day.
 */
export const PastDayMeal = Schema.Struct({ ...DayMeal.fields, date: Schema.String });
export type PastDayMeal = typeof PastDayMeal.Type;

const DatedFix = Schema.Struct({ ...PortionFix.fields, at: Instant });
type DatedFix = typeof DatedFix.Type;
const Correction = Schema.Struct({ text: Schema.String, at: Instant });

/** What a person eats and puts right, each list latest first and no longer than its readers need. */
export const HabitsState = Schema.Struct({
  meals: Schema.Array(PastDayMeal),
  /** The latest 60 for the estimates, then older ones that resize a food, so that progress has its latest 60 of those. */
  fixes: Schema.Array(DatedFix),
  /** In their words, or in the words of what they did. */
  corrections: Schema.Array(Correction),
});
export type HabitsState = typeof HabitsState.Type;

export const noHabits: HabitsState = { meals: [], fixes: [], corrections: [] };

/** Where and when an event was recorded, as a view is told. */
interface Recorded {
  readonly source: { readonly id: string };
  readonly at: DateTime.Utc;
}

const latestEaten = Order.mapInput(Order.flip(Order.Number), (meal: PastDayMeal) => meal.eatenAt);
/** Days reach the view in any order, and an import brings them long after. */
const latestSaid = Order.mapInput(Order.flip(Order.Number), (said: { readonly at: number }) => said.at);

/** The meals of one day changed, as the day itself folds them. */
function onDay(habits: HabitsState, { source }: Recorded, change: (day: DayState) => DayState): HabitsState {
  const date = dateOf(source.id);
  const others = Arr.filter(habits.meals, (meal) => meal.date !== date);
  const { meals } = change({ ...emptyDay, meals: Arr.filter(habits.meals, (meal) => meal.date === date) });
  const kept = Arr.map(meals, (meal) => ({
    ...meal,
    date,
    photos: [],
    items: Arr.map(meal.items, (line) => ({ ...line, unscaled: null })),
  }));
  return { ...habits, meals: Arr.take(Arr.sort([...others, ...kept], latestEaten), LATEST_MEALS) };
}

/** A food taken out says nothing of how far off the portions are. */
const isResize = ({ realQuantity }: DatedFix): boolean => realQuantity > 0;

function fixed(habits: HabitsState, { at }: Recorded, fixes: readonly PortionFix[]): HabitsState {
  const dated = Arr.map(fixes, (fix) => ({ ...fix, at: DateTime.toEpochMillis(at) }));
  const [latest, older] = Arr.splitAt(Arr.sort([...dated, ...habits.fixes], latestSaid), LATEST_FIXES);
  const missing = LATEST_FIXES - Arr.filter(latest, isResize).length;
  return { ...habits, fixes: [...latest, ...Arr.take(Arr.filter(older, isResize), missing)] };
}

function told(habits: HabitsState, { at }: Recorded, text: string): HabitsState {
  const corrections = [{ text, at: DateTime.toEpochMillis(at) }, ...habits.corrections];
  return { ...habits, corrections: Arr.take(Arr.sort(corrections, latestSaid), LATEST_CORRECTIONS) };
}

/** A food taken out was never on the plate: the strongest correction there is. */
function neverThere({ name, portion }: Said): PortionFix {
  return { name, unit: portion.unit, saidQuantity: portion.quantity, realQuantity: 0 };
}

/** What each event of a day changes here. The rest of them move no food, and teach nothing. */
export const foldHabits = {
  MealLogged: (habits: HabitsState, event: MealLogged, recorded: Recorded): HabitsState =>
    onDay(habits, recorded, (day) => foldDay.MealLogged(day, event)),
  MealEdited: (habits: HabitsState, event: MealEdited, recorded: Recorded): HabitsState =>
    onDay(habits, recorded, (day) => foldDay.MealEdited(day, event)),
  MealRemoved: (habits: HabitsState, event: MealRemoved, recorded: Recorded): HabitsState =>
    onDay(habits, recorded, (day) => foldDay.MealRemoved(day, event)),
  MealMovedAway: (habits: HabitsState, event: MealMovedAway, recorded: Recorded): HabitsState =>
    onDay(habits, recorded, (day) => foldDay.MealMovedAway(day, event)),
  FoodsAdded: (habits: HabitsState, event: FoodsAdded, recorded: Recorded): HabitsState =>
    onDay(habits, recorded, (day) => foldDay.FoodsAdded(day, event)),
  MealSplit: (habits: HabitsState, event: MealSplit, recorded: Recorded): HabitsState =>
    onDay(habits, recorded, (day) => foldDay.MealSplit(day, event)),
  MealRescaled: (habits: HabitsState, event: MealRescaled, recorded: Recorded): HabitsState =>
    onDay(habits, recorded, (day) => foldDay.MealRescaled(day, event)),
  EatenShareSet: (habits: HabitsState, event: EatenShareSet, recorded: Recorded): HabitsState =>
    onDay(habits, recorded, (day) => foldDay.EatenShareSet(day, event)),
  MealItemResized: (habits: HabitsState, event: MealItemResized, recorded: Recorded): HabitsState => {
    const resized = onDay(habits, recorded, (day) => foldDay.MealItemResized(day, event));
    const { name, portion: was } = event.said;
    const { quantity, unit } = event.item.portion;
    // The same portion in other words puts nothing right, and nothing can be read from a portion of nothing.
    if (event.choice || unit !== was.unit || was.quantity <= 0) return resized;
    return fixed(resized, recorded, [{ name, unit, saidQuantity: was.quantity, realQuantity: quantity }]);
  },
  MealItemSwapped: (habits: HabitsState, event: MealItemSwapped, recorded: Recorded): HabitsState => {
    const swapped = onDay(habits, recorded, (day) => foldDay.MealItemSwapped(day, event));
    return event.choice ? swapped : told(swapped, recorded, swapCorrection(event.said.name, event.item.name));
  },
  MealItemRemoved: (habits: HabitsState, event: MealItemRemoved, recorded: Recorded): HabitsState => {
    const removed = onDay(habits, recorded, (day) => foldDay.MealItemRemoved(day, event));
    if (event.choice) return removed;
    const learned = fixed(removed, recorded, [neverThere(event.said)]);
    // Said in words too when the model was already unsure, so the next photo of the same table does not invent it again.
    return event.said.confidence < COUNTED_CONFIDENCE
      ? told(learned, recorded, removalCorrection(event.said.name))
      : learned;
  },
  CookingConfirmed: (habits: HabitsState, event: CookingConfirmed, recorded: Recorded): HabitsState =>
    fixed(
      onDay(habits, recorded, (day) => foldDay.CookingConfirmed(day, event)),
      recorded,
      Arr.map(event.said, neverThere),
    ),
  MealCorrected: (habits: HabitsState, event: MealCorrected, recorded: Recorded): HabitsState =>
    told(
      onDay(habits, recorded, (day) => foldDay.MealCorrected(day, event)),
      recorded,
      event.words,
    ),
};
