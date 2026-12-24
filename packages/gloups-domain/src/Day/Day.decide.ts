import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { NotYours } from '../NotYours.rejection.ts';
import { mustOwn } from '../owned.ts';
import { declared, eatenShares, scaleSizes } from '../rules/meal.ts';
import { type AddFoods, FoodsAdded } from './AddFoods.command.ts';
import { type ClearPlans } from './ClearPlans.command.ts';
import { type ConfirmCooking, CookingConfirmed } from './ConfirmCooking.command.ts';
import { type ConfirmMealItem, MealItemConfirmed } from './ConfirmMealItem.command.ts';
import { type DayId, isDayId } from './Day.id.ts';
import { type DayState, holdsMeal, knowsMeal, photosFor, unreadOf } from './Day.state.ts';
import { type DismissReading, ReadingDismissed } from './DismissReading.command.ts';
import { type EditMeal, MealEdited } from './EditMeal.command.ts';
import { type ExpireEstimate } from './ExpireEstimate.command.ts';
import { EstimateFailed, type FailEstimate } from './FailEstimate.command.ts';
import { rescaledLine, resizedLine, swappedLine } from './figures.ts';
import { ItemNotFound } from './ItemNotFound.rejection.ts';
import { LastItem } from './LastItem.rejection.ts';
import { type LogMeal, MealLogged } from './LogMeal.command.ts';
import { arePhotosOf, type DayMeal, isNamed, isStill, lineAfter, linesOf, namedLines, newMeal, saidOf, titleOf } from './Meal.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';
import { FastNoted, type NoteFast } from './NoteFast.command.ts';
import { HungerNoted, type NoteHunger } from './NoteHunger.command.ts';
import { MealPlanned, type PlanMeal } from './PlanMeal.command.ts';
import { photosOf, sourceOf } from './Reading.ts';
import { MealCorrected, type RecordEstimate } from './RecordEstimate.command.ts';
import { type RemoveBoxes } from './RemoveBoxes.command.ts';
import { MealRemoved, type RemoveMeal } from './RemoveMeal.command.ts';
import { MealItemRemoved, type RemoveMealItem } from './RemoveMealItem.command.ts';
import { PlanRemoved, type RemovePlan } from './RemovePlan.command.ts';
import { MealRescaled, NothingMeasured, type RescaleMeal } from './RescaleMeal.command.ts';
import { MealItemResized, type ResizeMealItem } from './ResizeMealItem.command.ts';
import { ReadingRestarted, type RestartReading } from './RestartReading.command.ts';
import { EatenShareSet, type SetEatenShare } from './SetEatenShare.command.ts';
import { MealSplit, type SplitMeal, WholeMeal } from './SplitMeal.command.ts';
import { FoodSpotted, type SpotFood } from './SpotFood.command.ts';
import { AlternativeNotFound, MealItemSwapped, type SwapMealItem } from './SwapMealItem.command.ts';

/** The meal a command is about, for whoever owns the day. */
const mealOf = Effect.fn('mealOf')(function* (
  day: DayState,
  command: { readonly day: DayId; readonly mealId: string },
) {
  yield* mustOwn(command.day, isDayId);
  const meal = Option.getOrNull(Arr.findFirst(day.meals, (one) => one.id === command.mealId));
  return meal === null ? yield* MealNotFound.make() : meal;
});

const lineOf = Effect.fn('lineOf')(function* (
  day: DayState,
  command: { readonly day: DayId; readonly mealId: string; readonly itemId: string },
) {
  const meal = yield* mealOf(day, command);
  const line = Option.getOrNull(Arr.findFirst(meal.items, (one) => one.id === command.itemId));
  return line === null ? yield* ItemNotFound.make() : { meal, line };
});

/** The reading a run may still write to, null once it is over or another run began. */
function openReading(day: DayState, command: { readonly readingId: string; readonly attempt: number }) {
  return Option.getOrNull(
    Arr.findFirst(
      day.reading,
      (one) => one.id === command.readingId && one.attempt === command.attempt && one.failed === null,
    ),
  );
}

/**
 * What ends the readings of a meal that is there before their answer: said, so
 * that what they set aside is given back. One that failed says so already.
 */
export function overtaken({ day, mealId }: { readonly day: DayState; readonly mealId: string }): ReadingDismissed[] {
  const open = Arr.filter(day.reading, (one) => one.mealId === mealId && one.failed === null);
  return Arr.map(open, (one) => ReadingDismissed.make({ readingId: one.id, unread: one.foods.length === 0 }));
}

/** What removing a meal records: nothing for one that is neither there nor being read. */
function removal(day: DayState, mealId: string): MealRemoved[] {
  if (!knowsMeal({ day, mealId })) return [];
  return [MealRemoved.make({ mealId, photos: photosFor({ day, mealId }), unread: unreadOf({ day, mealId }) })];
}

/** What each command records on a day, or why it is refused. */
export const decideDay = {
  LogMeal: Effect.fn(function* (day: DayState, { day: id, items, mealId, photos, ...said }: LogMeal) {
    yield* mustOwn(id, isDayId);
    if (!arePhotosOf({ keys: photos, day: id, mealId })) return yield* NotYours.make();
    // Sent again after its receipt is gone: it is already here.
    if (holdsMeal({ day, mealId })) return [];
    return [
      ...overtaken({ day, mealId }),
      MealLogged.make({
        meal: newMeal({
          ...said,
          id: mealId,
          model: null,
          scale: null,
          // Written by hand because its photo could not be read: the photo is still its own.
          photos: photosFor({ day, mealId, sent: photos }),
          foods: items,
        }),
      }),
    ];
  }),
  EditMeal: Effect.fn(function* (day: DayState, command: EditMeal) {
    const meal = yield* mealOf(day, command);
    const title = command.title ?? meal.title;
    const mealType = command.mealType ?? meal.mealType;
    const eatenAt = command.eatenAt ?? meal.eatenAt;
    const same = title === meal.title && mealType === meal.mealType && eatenAt === meal.eatenAt;
    return same ? [] : [MealEdited.make({ mealId: meal.id, title, mealType, eatenAt })];
  }),
  RemoveMeal: Effect.fn(function* (day: DayState, command: RemoveMeal) {
    yield* mustOwn(command.day, isDayId);
    return removal(day, command.mealId);
  }),
  AddFoods: Effect.fn(function* (day: DayState, command: AddFoods) {
    const meal = yield* mealOf(day, command);
    const foods = Arr.map(command.items, declared);
    return [
      FoodsAdded.make({
        mealId: meal.id,
        readingId: null,
        items: linesOf({ meal, foods }),
        nextLine: lineAfter({ meal, foods }),
      }),
    ];
  }),
  ResizeMealItem: Effect.fn(function* (day: DayState, command: ResizeMealItem) {
    const { line, meal } = yield* lineOf(day, command);
    const { quantity, unit } = command;
    const choice = command.choice ?? false;
    if (quantity === line.portion.quantity && (unit ?? line.portion.unit) === line.portion.unit) return [];
    const item = resizedLine(line, { quantity, unit, scaling: meal });
    return [MealItemResized.make({ mealId: meal.id, itemId: line.id, item, said: saidOf(line), choice })];
  }),
  SwapMealItem: Effect.fn(function* (day: DayState, command: SwapMealItem) {
    const { line, meal } = yield* lineOf(day, command);
    // The phone that sent it twice wanted this food, and has it.
    if (line.name === command.name) return [];
    if (!Arr.some(line.alternatives, (one) => one.name === command.name)) return yield* AlternativeNotFound.make();
    const choice = command.choice ?? false;
    const item = swappedLine(line, command.name);
    return [MealItemSwapped.make({ mealId: meal.id, itemId: line.id, item, said: saidOf(line), choice })];
  }),
  ConfirmMealItem: Effect.fn(function* (day: DayState, command: ConfirmMealItem) {
    const { line, meal } = yield* lineOf(day, command);
    return line.confidence === 1 ? [] : [MealItemConfirmed.make({ mealId: meal.id, itemId: line.id })];
  }),
  RemoveMealItem: Effect.fn(function* (day: DayState, command: RemoveMealItem) {
    const { line, meal } = yield* lineOf(day, command);
    if (!Arr.some(meal.items, (one) => one.id !== line.id)) return yield* LastItem.make();
    const choice = command.choice ?? false;
    return [MealItemRemoved.make({ mealId: meal.id, itemId: line.id, said: saidOf(line), choice })];
  }),
  SplitMeal: Effect.fn(function* (day: DayState, command: SplitMeal) {
    const meal = yield* mealOf(day, command);
    // Sent again after its receipt is gone: it was split already.
    if (knowsMeal({ day, mealId: command.newMealId })) return [];
    const { itemIds } = command;
    if (!Arr.some(meal.items, (line) => isNamed({ itemId: line.id, itemIds }))) return yield* ItemNotFound.make();
    if (Arr.every(meal.items, (line) => isNamed({ itemId: line.id, itemIds }))) return yield* WholeMeal.make();
    return [
      MealSplit.make({
        mealId: meal.id,
        itemIds: Arr.map(namedLines({ meal, itemIds }), (line) => line.id),
        meal: newMeal({
          ...meal,
          id: command.newMealId,
          // A minute later, so the two keep their order.
          eatenAt: meal.eatenAt + 60_000,
          title: titleOf({ meal, itemIds }),
          scale: null,
          photos: [],
          foods: namedLines({ meal, itemIds }),
        }),
      }),
    ];
  }),
  RescaleMeal: Effect.fn(function* (day: DayState, command: RescaleMeal) {
    const meal = yield* mealOf(day, command);
    if (meal.scale === null) return yield* NothingMeasured.make();
    const scaleFactor = scaleSizes[command.size];
    if (scaleFactor === meal.scaleFactor) return [];
    const items = Arr.map(meal.items, (line) => rescaledLine(line, { scaleFactor, eatenShare: meal.eatenShare }));
    return [MealRescaled.make({ mealId: meal.id, scaleFactor, items })];
  }),
  SetEatenShare: Effect.fn(function* (day: DayState, command: SetEatenShare) {
    const meal = yield* mealOf(day, command);
    const eatenShare = eatenShares[command.share];
    if (eatenShare === meal.eatenShare) return [];
    const items = Arr.map(meal.items, (line) => rescaledLine(line, { scaleFactor: meal.scaleFactor, eatenShare }));
    return [EatenShareSet.make({ mealId: meal.id, eatenShare, items })];
  }),
  ConfirmCooking: Effect.fn(function* (day: DayState, command: ConfirmCooking) {
    const meal = yield* mealOf(day, command);
    const assumed = Arr.filter(meal.items, (line) => line.hidden);
    if (assumed.length === 0) return [];
    if (command.fat) return [CookingConfirmed.make({ mealId: meal.id, fat: true, said: [] })];
    if (Arr.every(meal.items, (line) => line.hidden)) return yield* LastItem.make();
    return [CookingConfirmed.make({ mealId: meal.id, fat: false, said: Arr.map(assumed, saidOf) })];
  }),
  DismissReading: Effect.fn(function* (day: DayState, command: DismissReading) {
    yield* mustOwn(command.day, isDayId);
    const reading = Option.getOrNull(Arr.findFirst(day.reading, (one) => one.id === command.readingId));
    if (reading === null) return [];
    if (reading.aim._tag === 'NewMeal') return removal(day, reading.mealId);
    const unread = reading.failed === null && reading.foods.length === 0;
    return [ReadingDismissed.make({ readingId: reading.id, unread })];
  }),
  RestartReading: (day: DayState, { attempt, readingId }: RestartReading) => {
    const reading = Option.getOrNull(Arr.findFirst(day.reading, (one) => one.id === readingId));
    if (reading === null || reading.failed !== null || attempt < reading.attempt) return [];
    const same = attempt === reading.attempt && reading.foods.length === 0;
    return same ? [] : [ReadingRestarted.make({ readingId, attempt })];
  },
  SpotFood: (day: DayState, command: SpotFood) =>
    openReading(day, command) === null
      ? []
      : [FoodSpotted.make({ readingId: command.readingId, food: command.food })],
  RecordEstimate: (day: DayState, command: RecordEstimate) => {
    const reading = openReading(day, command);
    if (reading === null) return [];
    const { aim, id: readingId, mealId } = reading;
    if (aim._tag === 'NewMeal') {
      return [
        MealLogged.make({
          meal: newMeal({
            id: mealId,
            eatenAt: command.eatenAt,
            mealType: command.mealType,
            source: sourceOf(aim),
            title: command.title,
            spread: command.spread,
            model: command.model,
            scale: command.scale,
            photos: photosOf(aim),
            foods: command.items,
          }),
        }),
      ];
    }
    const meal: DayMeal | null = Option.getOrNull(Arr.findFirst(day.meals, (one) => one.id === mealId));
    // Never so: a meal takes its readings with it.
    if (meal === null) return [];
    if (command.corrects !== null && !isStill({ meal, read: command.corrects })) {
      return [EstimateFailed.make({ readingId, reason: 'changed' })];
    }
    const items = linesOf({ meal, foods: command.items });
    const nextLine = lineAfter({ meal, foods: command.items });
    return aim._tag === 'MoreFoods'
      ? [FoodsAdded.make({ mealId: meal.id, readingId, items, nextLine })]
      : [
          MealCorrected.make({
            mealId: meal.id,
            readingId,
            words: aim.text,
            title: command.title,
            mealType: command.mealType,
            spread: command.spread,
            items,
            nextLine,
          }),
        ];
  },
  FailEstimate: (day: DayState, command: FailEstimate) =>
    openReading(day, command) === null
      ? []
      : [EstimateFailed.make({ readingId: command.readingId, reason: command.reason })],
  ExpireEstimate: (day: DayState, { readingId }: ExpireEstimate) =>
    Arr.some(day.reading, (one) => one.id === readingId && one.failed === null)
      ? [EstimateFailed.make({ readingId, reason: 'unavailable' })]
      : [],
  NoteHunger: Effect.fn(function* (day: DayState, command: NoteHunger) {
    yield* mustOwn(command.day, isDayId);
    return day.hunger === command.level ? [] : [HungerNoted.make({ level: command.level })];
  }),
  NoteFast: Effect.fn(function* (day: DayState, { day: id, fasted, mealType }: NoteFast) {
    yield* mustOwn(id, isDayId);
    return Arr.contains(day.fasted, mealType) === fasted ? [] : [FastNoted.make({ mealType, fasted })];
  }),
  PlanMeal: Effect.fn(function* (_: DayState, { day: id, mealType, plan }: PlanMeal) {
    yield* mustOwn(id, isDayId);
    return [MealPlanned.make({ plan: { ...plan, mealType, doneMealId: null } })];
  }),
  RemovePlan: Effect.fn(function* (day: DayState, { day: id, mealType }: RemovePlan) {
    yield* mustOwn(id, isDayId);
    return Arr.some(day.plans, (plan) => plan.mealType === mealType) ? [PlanRemoved.make({ mealType })] : [];
  }),
  ClearPlans: Effect.fn(function* (day: DayState, command: ClearPlans) {
    yield* mustOwn(command.day, isDayId);
    const uneaten = Arr.filter(day.plans, (plan) => plan.doneMealId === null);
    return Arr.map(uneaten, ({ mealType }) => PlanRemoved.make({ mealType }));
  }),
  RemoveBoxes: (day: DayState, { batchId }: RemoveBoxes) => {
    const boxes = Arr.filter(day.plans, (plan) => plan.batchId === batchId && plan.doneMealId === null);
    return Arr.map(boxes, ({ mealType }) => PlanRemoved.make({ mealType }));
  },
};
