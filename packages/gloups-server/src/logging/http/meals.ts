import { Effect } from 'effect';
import type { FavoriteLine, MealType } from '@gloups/contracts';
import { BadRequestException, NotFoundException } from '../../http/errors';
import { UserId } from '../../shared/domain/user-id';
import type { MealEntry, Meals } from '../application/meals';
import type {
  AlternativeNotFound,
  ItemNotFound,
  ItemNotMeasurable,
  LastItem,
  MealNotFound,
  MealUpstream,
  NotFood,
  NothingMeasured,
  WholeMeal,
} from '../domain/errors';

export type { FrequentMeal } from '../domain/meal';

type MealFailure =
  | AlternativeNotFound
  | ItemNotFound
  | ItemNotMeasurable
  | LastItem
  | MealNotFound
  | MealUpstream
  | NotFood
  | NothingMeasured
  | WholeMeal;

/**
 * The one place a meal failure takes on an HTTP shape. A refusal from outside
 * comes back whole: the coach tells a spent quota from a missing meal by its class.
 */
function httpFailure(error: MealFailure): Error {
  switch (error._tag) {
    case 'MealUpstream':
      return error.cause;
    case 'MealNotFound':
      return new NotFoundException('meal_not_found');
    case 'ItemNotFound':
      return new NotFoundException('item_not_found');
    case 'AlternativeNotFound':
      return new NotFoundException('alternative_not_found');
    case 'ItemNotMeasurable':
      return new NotFoundException('item_not_measurable');
    case 'LastItem':
      return new BadRequestException('last_item');
    case 'WholeMeal':
      return new BadRequestException('whole_meal');
    case 'NothingMeasured':
      return new BadRequestException('nothing_measured');
    case 'NotFood':
      return new BadRequestException('not_food');
  }
}

/** The shape routes and other services use: HTTP failures, plain ids, and a default clock. */
export function mealsService(meals: Meals['Service']) {
  const id = (userId: string) => UserId.make(userId);
  const http = Effect.mapError(httpFailure);
  return {
    frequent: (userId: string, limit?: number) => meals.frequent(id(userId), limit),
    repeat: (userId: string, mealId: string, now: Date = new Date(), requestId?: string, mealType?: MealType) =>
      http(meals.repeat(id(userId), mealId, now, requestId, mealType)),
    get: (userId: string, mealId: string) => http(meals.get(id(userId), mealId)),
    photoKey: (userId: string, mealId: string, photoId?: string) =>
      http(meals.photoKey(id(userId), mealId, photoId)),
    remove: (userId: string, mealId: string) => http(meals.remove(id(userId), mealId)),
    update: (
      userId: string,
      mealId: string,
      patch: { mealType?: MealType; title?: string; eatenAt?: Date },
    ) => http(meals.update(id(userId), mealId, patch)),
    swapItem: (userId: string, mealId: string, itemId: string, name: string, learn?: boolean) =>
      http(meals.swapItem(id(userId), mealId, itemId, name, learn)),
    confirmItem: (userId: string, mealId: string, itemId: string) =>
      http(meals.confirmItem(id(userId), mealId, itemId)),
    resize: (
      userId: string,
      mealId: string,
      itemId: string,
      quantity: number,
      unit?: string,
      learn?: boolean,
    ) => http(meals.resize(id(userId), mealId, itemId, quantity, unit, learn)),
    create: (userId: string, input: MealEntry, now: Date = new Date()) => meals.create(id(userId), input, now),
    addItems: (userId: string, mealId: string, input: { text: string } | { items: FavoriteLine[] }) =>
      http(meals.addItems(id(userId), mealId, input)),
    removeItem: (userId: string, mealId: string, itemId: string, learn?: boolean) =>
      http(meals.removeItem(id(userId), mealId, itemId, learn)),
    split: (userId: string, mealId: string, itemIds: string[]) =>
      http(meals.split(id(userId), mealId, itemIds)),
    rescale: (userId: string, mealId: string, size: Parameters<Meals['Service']['rescale']>[2]) =>
      http(meals.rescale(id(userId), mealId, size)),
    confirmCooking: (userId: string, mealId: string, fat: boolean) =>
      http(meals.confirmCooking(id(userId), mealId, fat)),
    setEatenShare: (userId: string, mealId: string, share: Parameters<Meals['Service']['setEatenShare']>[2]) =>
      http(meals.setEatenShare(id(userId), mealId, share)),
    correct: (userId: string, mealId: string, text: string) => http(meals.correct(id(userId), mealId, text)),
  };
}

export type MealsService = ReturnType<typeof mealsService>;
