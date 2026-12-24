import { CorrectWeighIn } from '@gloups/domain/Body/CorrectWeighIn.command';
import { DeleteWeighIn } from '@gloups/domain/Body/DeleteWeighIn.command';
import { SetTimeZone } from '@gloups/domain/Body/SetTimeZone.command';
import { SyncHealth } from '@gloups/domain/Body/SyncHealth.command';
import { WeighIn } from '@gloups/domain/Body/WeighIn.command';
import { AddFoods } from '@gloups/domain/Day/AddFoods.command';
import { AskEstimate } from '@gloups/domain/Day/AskEstimate.command';
import { ConfirmCooking } from '@gloups/domain/Day/ConfirmCooking.command';
import { ConfirmMealItem } from '@gloups/domain/Day/ConfirmMealItem.command';
import { DismissReading } from '@gloups/domain/Day/DismissReading.command';
import { EatPlanned } from '@gloups/domain/Day/EatPlanned.command';
import { EditMeal } from '@gloups/domain/Day/EditMeal.command';
import { LogMeal } from '@gloups/domain/Day/LogMeal.command';
import { type DayId, dayOf } from '@gloups/domain/Day/Day.id';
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
import { AddShoppingItem } from '@gloups/domain/Kitchen/AddShoppingItem.command';
import { ChangePantry } from '@gloups/domain/Kitchen/ChangePantry.command';
import { CheckShoppingItem } from '@gloups/domain/Kitchen/CheckShoppingItem.command';
import { PinFavorite } from '@gloups/domain/Kitchen/PinFavorite.command';
import { RemoveShoppingItems } from '@gloups/domain/Kitchen/RemoveShoppingItems.command';
import { RetouchFavorite } from '@gloups/domain/Kitchen/RetouchFavorite.command';
import { fittedPlan } from '@gloups/domain/Kitchen/fitted';
import { StockUp } from '@gloups/domain/Kitchen/StockUp.command';
import { UnpinFavorite } from '@gloups/domain/Kitchen/UnpinFavorite.command';
import { UseFavorite } from '@gloups/domain/Kitchen/UseFavorite.command';
import { MealType } from '@gloups/domain/rules/meal';
import { foodFromPlan, PlannedMeal } from '@gloups/domain/rules/planned';
import * as Arr from 'effect/Array';
import * as Match from 'effect/Match';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

const onBody = [WeighIn, CorrectWeighIn, DeleteWeighIn, SyncHealth, SetTimeZone] as const;
const onShopping = [AddShoppingItem, CheckShoppingItem, RemoveShoppingItems, ChangePantry, StockUp] as const;
const onFavorites = [PinFavorite, RetouchFavorite, UnpinFavorite] as const;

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
      ...onBody,
      ...onShopping,
      ...onFavorites,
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
  Schema.Struct({
    write: UseFavorite,
    /** How often it had been used, as the screen had it: a use says no more than "once more". */
    uses: Schema.Int,
  }),
]);
export type Draft = typeof Draft.Type;
export type Write = Draft['write'];

/** Whether a write is one of these commands. */
const among =
  <C extends { readonly tag: string; readonly Type: unknown }>(commands: readonly C[]) =>
  (write: Write): write is Extract<Write, C['Type']> =>
    Arr.some(commands, ({ tag }) => tag === write._tag);
export const isOnBody = among(onBody);
export const isOnShopping = among(onShopping);
export const isOnFavorites = among([...onFavorites, UseFavorite]);

/** As the server names the stream of a day, in a receipt. */
export const dayStream = (day: string) => `Day/${day}`;
export const bodyStream = (person: string) => `Body/${person}`;
export const shoppingStream = (person: string) => `ShoppingList/${person}`;
export const favoritesStream = (person: string) => `Favorites/${person}`;

/** What a write shows on, named as the server names its streams. */
export function streamsOf(write: Write): string[] {
  if (isOnBody(write)) return [bodyStream(write.person)];
  if (isOnShopping(write)) return [shoppingStream(write.person)];
  if (isOnFavorites(write)) return [favoritesStream(write.person)];
  return 'day' in write ? [dayStream(write.day)] : Arr.dedupe([dayStream(write.from), dayStream(write.to)]);
}

const meal = ({ mealId }: { readonly mealId: string }) => [`meal/${mealId}`];
const plan = (day: string, mealType: string) => `plan/${day}/${mealType}`;
const weight = ({ at }: { readonly at: number }) => [`weight/${at}`];
// What is on a list decides what a later write does to it, so all of them go in order.
const SHOPPING = 'shopping';
/** What a change to the plans of these days is about: each of their moments, and the list, which holds what they need. */
export const plansOn = (days: readonly DayId[]): string[] =>
  Arr.flatMap(days, (day) => [SHOPPING, ...Arr.map(MealType.literals, (mealType) => plan(day, mealType))]);
const line = ({ itemId }: { readonly itemId: string }) => [SHOPPING, `line/${itemId}`];
const favorite = ({ favoriteId }: { readonly favoriteId: string }) => ['favorites', `favorite/${favoriteId}`];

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
  NoteHunger: ({ day }) => [`hunger/${day}`],
  NoteFast: ({ day, mealType }) => [`fast/${day}/${mealType}`],
  WeighIn: weight,
  CorrectWeighIn: weight,
  DeleteWeighIn: weight,
  SyncHealth: ({ activity, weights }) => [
    ...Arr.map(activity, ({ date }) => `activity/${date}`),
    ...Arr.flatMap(weights, weight),
  ],
  SetTimeZone: () => ['time zone'],
  AddShoppingItem: line,
  CheckShoppingItem: line,
  RemoveShoppingItems: () => [SHOPPING],
  ChangePantry: () => [SHOPPING],
  StockUp: ({ person, plannedFor }) =>
    plannedFor === null ? [SHOPPING] : [SHOPPING, plan(dayOf(person, plannedFor.date), plannedFor.mealType)],
  PinFavorite: ({ favorite: { id } }) => favorite({ favoriteId: id }),
  RetouchFavorite: favorite,
  UnpinFavorite: favorite,
  UseFavorite: favorite,
});

/** The names of what a write brings about: a later one on these makes no sense without it. */
export function madeBy({ commandId, draft: { write } }: { readonly commandId: string; readonly draft: Draft }): string[] {
  switch (write._tag) {
    case 'PlanMeal':
    case 'RemovePlan':
      // Each says what a moment holds from then on, whatever it held.
      return namesOf(write);
    case 'LogMeal':
    case 'EatPlanned':
      return meal(write);
    case 'AskEstimate':
      return write.aim._tag === 'NewMeal' ? meal(write) : [];
    case 'SplitMeal':
      return meal({ mealId: write.newMealId });
    case 'AddShoppingItem':
      return [`line/${write.itemId}`];
    case 'StockUp':
      // As the list names them: by the command, and their place in it.
      return Arr.map(write.lines, (_, at) => `line/${commandId}.${at}`);
    case 'PinFavorite':
      return [`favorite/${write.favorite.id}`];
    default:
      return [];
  }
}

/**
 * The meal a plan became, once the server has no such plan any more: another
 * phone planned something else, or the boxes of a session came in its place. It
 * was eaten all the same.
 */
export function eatenAnyway(draft: Draft): Draft | null {
  if (!('plan' in draft)) return null;
  const { eatenAt, mealId, mealType, to } = draft.write;
  // An old plan may be longer than what is accepted now, or have no name.
  const plan = { ...draft.plan, ...fittedPlan(draft.plan) };
  const said = {
    day: to,
    mealId,
    eatenAt,
    mealType,
    source: 'manual',
    title: plan.title,
    spread: 0,
    photos: [],
    items: [foodFromPlan(plan)],
  } as const;
  return LogMeal.makeOption(said).pipe(Option.map((write) => ({ write })), Option.getOrNull);
}

/** Where the photos a write names are kept. */
export function photosIn(write: Write): readonly string[] {
  if (write._tag === 'LogMeal') return write.photos;
  return write._tag === 'AskEstimate' ? photosOf(write.aim) : [];
}
