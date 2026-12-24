import { CorrectWeighIn } from '@gloups/domain/Body/CorrectWeighIn.command';
import { DeleteWeighIn } from '@gloups/domain/Body/DeleteWeighIn.command';
import { SyncHealth } from '@gloups/domain/Body/SyncHealth.command';
import { WeighIn } from '@gloups/domain/Body/WeighIn.command';
import { AddFoods } from '@gloups/domain/Day/AddFoods.command';
import { AskEstimate } from '@gloups/domain/Day/AskEstimate.command';
import { ClearPlans } from '@gloups/domain/Day/ClearPlans.command';
import { ConfirmCooking } from '@gloups/domain/Day/ConfirmCooking.command';
import { ConfirmMealItem } from '@gloups/domain/Day/ConfirmMealItem.command';
import { DismissReading } from '@gloups/domain/Day/DismissReading.command';
import { EatPlanned } from '@gloups/domain/Day/EatPlanned.command';
import { EditMeal } from '@gloups/domain/Day/EditMeal.command';
import { LogMeal } from '@gloups/domain/Day/LogMeal.command';
import { DayMeal } from '@gloups/domain/Day/Meal';
import { MoveMeal } from '@gloups/domain/Day/MoveMeal.command';
import { NoteFast } from '@gloups/domain/Day/NoteFast.command';
import { NoteHunger } from '@gloups/domain/Day/NoteHunger.command';
import { PlanMeal } from '@gloups/domain/Day/PlanMeal.command';
import { photosOf } from '@gloups/domain/Day/Reading';
import { RemoveMeal } from '@gloups/domain/Day/RemoveMeal.command';
import { RemoveMealItem } from '@gloups/domain/Day/RemoveMealItem.command';
import { RemovePlan } from '@gloups/domain/Day/RemovePlan.command';
import { RescaleMeal } from '@gloups/domain/Day/RescaleMeal.command';
import { ResizeMealItem } from '@gloups/domain/Day/ResizeMealItem.command';
import { SetEatenShare } from '@gloups/domain/Day/SetEatenShare.command';
import { SplitMeal } from '@gloups/domain/Day/SplitMeal.command';
import { SwapMealItem } from '@gloups/domain/Day/SwapMealItem.command';
import { MealType } from '@gloups/domain/rules/meal';
import { PlannedMeal } from '@gloups/domain/rules/planned';
import * as Arr from 'effect/Array';
import * as Match from 'effect/Match';
import * as Schema from 'effect/Schema';

/**
 * What can wait for a network, with what the phone must remember to show it
 * meanwhile. Two writes on the body are missing on purpose: `AcknowledgeReview`
 * and `UndoReview` do not name a review, so days later they would act on one
 * the person never saw.
 */
export const Draft = Schema.Union([
  Schema.Struct({
    write: Schema.Union([
      EditMeal,
      RemoveMeal,
      ResizeMealItem,
      SwapMealItem,
      ConfirmMealItem,
      RemoveMealItem,
      SplitMeal,
      RescaleMeal,
      SetEatenShare,
      ConfirmCooking,
      DismissReading,
      NoteHunger,
      NoteFast,
      PlanMeal,
      RemovePlan,
      ClearPlans,
      WeighIn,
      CorrectWeighIn,
      DeleteWeighIn,
      SyncHealth,
    ]),
  }),
  Schema.Struct({
    write: Schema.Union([LogMeal, AskEstimate]),
    /** The file of the photo it names, when that photo is still to be sent: a name `PhotoFiles` reads. */
    photo: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    write: Schema.Union([AddFoods, MoveMeal]),
    /** The meal as it was on the screen: the day it moves to does not hold it. */
    meal: DayMeal,
  }),
  Schema.Struct({
    write: EatPlanned,
    /** The plan as it was on the screen: the day it is eaten may not hold it. */
    plan: PlannedMeal,
  }),
]);
export type Draft = typeof Draft.Type;
export type Write = Draft['write'];

/** As the server names the stream of a day, in a receipt. */
export const dayStream = (day: string) => `Day/${day}`;
export const bodyStream = (person: string) => `Body/${person}`;

/** The days and the body a write shows on, named as the server names their streams. */
export function streamsOf(write: Write): string[] {
  if ('person' in write) return [bodyStream(write.person)];
  return 'day' in write ? [dayStream(write.day)] : Arr.dedupe([dayStream(write.from), dayStream(write.to)]);
}

const meal = ({ mealId }: { readonly mealId: string }) => [`meal/${mealId}`];
const plan = (day: string, mealType: string) => `plan/${day}/${mealType}`;
const weight = ({ at }: { readonly at: number }) => [`weight/${at}`];

/** What a write is about. While one waits, a later one that shares a name waits behind it. */
export const namesOf: (write: Write) => string[] = Match.typeTags<Write>()({
  LogMeal: meal,
  EditMeal: meal,
  RemoveMeal: meal,
  AddFoods: meal,
  ResizeMealItem: meal,
  SwapMealItem: meal,
  ConfirmMealItem: meal,
  RemoveMealItem: meal,
  SplitMeal: ({ mealId, newMealId }) => [`meal/${mealId}`, `meal/${newMealId}`],
  RescaleMeal: meal,
  SetEatenShare: meal,
  ConfirmCooking: meal,
  MoveMeal: meal,
  AskEstimate: ({ mealId, readingId }) => [`meal/${mealId}`, `reading/${readingId}`],
  DismissReading: ({ readingId }) => [`reading/${readingId}`],
  EatPlanned: ({ from, mealId, mealType }) => [`meal/${mealId}`, plan(from, mealType)],
  PlanMeal: ({ day, mealType }) => [plan(day, mealType)],
  RemovePlan: ({ day, mealType }) => [plan(day, mealType)],
  ClearPlans: ({ day }) => Arr.map(MealType.literals, (mealType) => plan(day, mealType)),
  NoteHunger: ({ day }) => [`hunger/${day}`],
  NoteFast: ({ day, mealType }) => [`fast/${day}/${mealType}`],
  WeighIn: weight,
  CorrectWeighIn: weight,
  DeleteWeighIn: weight,
  SyncHealth: ({ activity, weights }) => [
    ...Arr.map(activity, ({ date }) => `activity/${date}`),
    ...Arr.flatMap(weights, weight),
  ],
});

/** The name of the meal a write brings about, if it does. */
export function madeBy(write: Write): string | null {
  if (write._tag === 'SplitMeal') return `meal/${write.newMealId}`;
  const makes =
    write._tag === 'LogMeal' ||
    write._tag === 'EatPlanned' ||
    (write._tag === 'AskEstimate' && write.aim._tag === 'NewMeal');
  return makes ? `meal/${write.mealId}` : null;
}

/** Where the photos a write names are kept. */
export function photosIn(write: Write): readonly string[] {
  if (write._tag === 'LogMeal') return write.photos;
  return write._tag === 'AskEstimate' ? photosOf(write.aim) : [];
}
