import { CorrectWeighIn } from '@gloups/domain/Body/CorrectWeighIn.command';
import type { BodyState } from '@gloups/domain/Body/Body.state';
import { DeleteWeighIn } from '@gloups/domain/Body/DeleteWeighIn.command';
import { SetTimeZone } from '@gloups/domain/Body/SetTimeZone.command';
import { SyncHealth } from '@gloups/domain/Body/SyncHealth.command';
import { WeighIn } from '@gloups/domain/Body/WeighIn.command';
import { AddFoods } from '@gloups/domain/Day/AddFoods.command';
import { ConfirmCooking } from '@gloups/domain/Day/ConfirmCooking.command';
import { ConfirmMealItem } from '@gloups/domain/Day/ConfirmMealItem.command';
import type { DayId } from '@gloups/domain/Day/Day.id';
import type { DayState } from '@gloups/domain/Day/Day.state';
import { DismissReading } from '@gloups/domain/Day/DismissReading.command';
import { EatPlanned } from '@gloups/domain/Day/EatPlanned.command';
import { EditMeal } from '@gloups/domain/Day/EditMeal.command';
import { MoveMeal } from '@gloups/domain/Day/MoveMeal.command';
import { NoteFast } from '@gloups/domain/Day/NoteFast.command';
import { NoteHunger } from '@gloups/domain/Day/NoteHunger.command';
import { PlanMeal } from '@gloups/domain/Day/PlanMeal.command';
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
import type { FavoritesState } from '@gloups/domain/Kitchen/Favorites.state';
import { PinFavorite } from '@gloups/domain/Kitchen/PinFavorite.command';
import { RemoveShoppingItems } from '@gloups/domain/Kitchen/RemoveShoppingItems.command';
import { RetouchFavorite } from '@gloups/domain/Kitchen/RetouchFavorite.command';
import type { ShoppingState } from '@gloups/domain/Kitchen/Shopping.state';
import { StockUp } from '@gloups/domain/Kitchen/StockUp.command';
import { UnpinFavorite } from '@gloups/domain/Kitchen/UnpinFavorite.command';
import { UseFavorite } from '@gloups/domain/Kitchen/UseFavorite.command';
import { MealType } from '@gloups/domain/rules/meal';
import { dishOf, planOf } from '@gloups/domain/rules/planned';
import * as Arr from 'effect/Array';
import * as Rec from 'effect/Record';

import type { Draft, Write } from '../src/Write.ts';
import { asked, copyOf, food, logged, monday, noon, photographed, sam, tuesday } from './fixtures.ts';

/** What someone sees when they do something, and the choices they then make. */
export interface Seen {
  /** The day they are on, and the other one. */
  readonly day: DayId;
  readonly state: DayState;
  readonly body: BodyState;
  readonly shopping: ShoppingState;
  readonly favorites: FavoritesState;
  /** A name nothing else has. */
  readonly fresh: string;
  /** Which of several, as any whole number. */
  readonly choice: number;
}

const pick = <A>(from: readonly A[], choice: number): A | undefined => from[choice % Math.max(1, from.length)];

type Meal = DayState['meals'][number];
type Line = Meal['items'][number];

/** Something done to a meal there is. */
const onMeal =
  (draft: (meal: Meal, seen: Seen) => Draft | null) =>
  (seen: Seen): Draft | null => {
    const meal = pick(seen.state.meals, seen.choice);
    return meal === undefined ? null : draft(meal, seen);
  };
const onLine = (draft: (names: { day: DayId; mealId: string; itemId: string }, line: Line, seen: Seen) => Draft | null) =>
  onMeal((meal, seen) => {
    const line = pick(meal.items, seen.choice);
    return line === undefined ? null : draft({ day: seen.day, mealId: meal.id, itemId: line.id }, line, seen);
  });
const onWeight =
  (draft: (at: number, seen: Seen) => Draft) =>
  ({ body, ...seen }: Seen): Draft | null => {
    const reading = pick(body.weighIns, seen.choice);
    return reading === undefined ? null : draft(reading.at, { body, ...seen });
  };

const onItem =
  (draft: (item: ShoppingState['items'][number], seen: Seen) => Draft | null) =>
  (seen: Seen): Draft | null => {
    const item = pick(seen.shopping.items, seen.choice);
    return item === undefined ? null : draft(item, seen);
  };
const onFavorite =
  (draft: (favorite: FavoritesState['favorites'][number], seen: Seen) => Draft) =>
  (seen: Seen): Draft | null => {
    const favorite = pick(seen.favorites.favorites, seen.choice);
    return favorite === undefined ? null : draft(favorite, seen);
  };

/** What each dish needs. Some of it is on the list already, or always at home. */
const NEEDS = ['Lentils', 'Carrots', 'Parsley', 'Milk', 'Salt', 'Cod'];
const mealType = ({ choice }: Seen) => pick(MealType.literals, choice) ?? 'snack';
const otherDay = ({ choice, day }: Seen) => (choice % 3 === 0 ? day : day === monday ? tuesday : monday);
const foods = ({ choice }: Seen) => [food({ name: `Food ${choice}`, kcal: 50 + choice })];

/** Every write that waits, as a screen makes it from what it shows. Null when there is nothing to do it to. */
export const draftOf: Readonly<Record<Write['_tag'], (seen: Seen) => Draft | null>> = {
  LogMeal: ({ day, fresh }) => ({ write: logged({ day, mealId: fresh }) }),
  EditMeal: onMeal((meal, seen) => ({
    write: EditMeal.make({ day: seen.day, mealId: meal.id, title: `Title ${seen.choice}`, mealType: mealType(seen) }),
  })),
  RemoveMeal: onMeal((meal, { day }) => ({ write: RemoveMeal.make({ day, mealId: meal.id }) })),
  AddFoods: onMeal((meal, seen) => ({
    write: AddFoods.make({ day: seen.day, mealId: meal.id, items: foods(seen) }),
    meal,
  })),
  ResizeMealItem: onLine((names, _, { choice }) => ({
    write: ResizeMealItem.make({ ...names, quantity: 10 + choice, choice: choice % 2 === 0 }),
  })),
  SwapMealItem: onLine((names, { alternatives }, { choice }) => {
    const other = pick(alternatives, choice);
    return other === undefined ? null : { write: SwapMealItem.make({ ...names, name: other.name }) };
  }),
  ConfirmMealItem: onLine((names) => ({ write: ConfirmMealItem.make(names) })),
  RemoveMealItem: onMeal((meal, { choice, day }) => {
    const line = pick(meal.items, choice);
    return line === undefined || meal.items.length < 2
      ? null
      : { write: RemoveMealItem.make({ day, mealId: meal.id, itemId: line.id }) };
  }),
  SplitMeal: onMeal((meal, { choice, day, fresh }) => {
    const line = pick(meal.items, choice);
    return line === undefined || meal.items.length < 2
      ? null
      : { write: SplitMeal.make({ day, mealId: meal.id, itemIds: [line.id], newMealId: fresh }) };
  }),
  RescaleMeal: onMeal((meal, { choice, day }) =>
    meal.scale === null
      ? null
      : { write: RescaleMeal.make({ day, mealId: meal.id, size: choice % 2 === 0 ? 'smaller' : 'larger' }) },
  ),
  SetEatenShare: onMeal((meal, { choice, day }) => ({
    write: SetEatenShare.make({ day, mealId: meal.id, share: choice % 2 === 0 ? 'halfLeft' : 'quarterLeft' }),
  })),
  ConfirmCooking: onMeal((meal, { choice, day }) => {
    const fat = choice % 2 === 0 || Arr.every(meal.items, ({ hidden }) => hidden);
    return { write: ConfirmCooking.make({ day, mealId: meal.id, fat }) };
  }),
  MoveMeal: onMeal((meal, seen) => ({
    write: MoveMeal.make({
      from: seen.day,
      to: otherDay(seen),
      mealId: meal.id,
      eatenAt: noon + seen.choice,
      mealType: mealType(seen),
    }),
    meal,
  })),
  EatPlanned: (seen) => {
    const plan = Arr.findFirst(seen.state.plans, ({ doneMealId }) => doneMealId === null);
    return plan._tag === 'None'
      ? null
      : {
          write: EatPlanned.make({
            from: seen.day,
            to: otherDay(seen),
            mealType: plan.value.mealType,
            dish: dishOf(plan.value),
            mealId: seen.fresh,
            eatenAt: noon,
          }),
          plan: plan.value,
        };
  },
  AskEstimate: ({ choice, day, fresh, state }) => {
    const meal = pick(state.meals, choice);
    if (choice % 3 === 0 && meal !== undefined) {
      return { write: asked({ day, mealId: meal.id, readingId: fresh, aim: { _tag: 'MoreFoods', text: 'a flan' } }) };
    }
    const { aim } = choice % 3 === 1 ? photographed(fresh) : asked({ mealId: fresh });
    return { write: asked({ day, mealId: fresh, aim }) };
  },
  DismissReading: ({ choice, day, state }) => {
    const reading = pick(state.reading, choice);
    return reading === undefined ? null : { write: DismissReading.make({ day, readingId: reading.id }) };
  },
  NoteHunger: ({ choice, day }) => ({ write: NoteHunger.make({ day, level: choice % 2 === 0 ? 'hungry' : 'ok' }) }),
  NoteFast: ({ choice, day }) => ({
    write: NoteFast.make({ day, mealType: choice % 2 === 0 ? 'breakfast' : 'dinner', fasted: choice % 4 < 2 }),
  }),
  PlanMeal: (seen) => ({
    write: PlanMeal.make({
      day: seen.day,
      mealType: mealType(seen),
      plan: planOf({ title: `Plan ${seen.choice}`, totalKcal: 500 }),
    }),
  }),
  RemovePlan: ({ choice, day, state }) => {
    const plan = pick(state.plans, choice);
    return plan === undefined ? null : { write: RemovePlan.make({ day, mealType: plan.mealType, dish: dishOf(plan) }) };
  },
  WeighIn: ({ choice }) => ({ write: WeighIn.make({ person: sam, at: noon + (choice % 5), kg: 60 + choice / 10 }) }),
  CorrectWeighIn: onWeight((at, { choice }) => ({
    write: CorrectWeighIn.make({ person: sam, at, kg: 70 + choice / 10 }),
  })),
  DeleteWeighIn: onWeight((at) => ({ write: DeleteWeighIn.make({ person: sam, at }) })),
  SyncHealth: ({ choice }) => ({
    write: SyncHealth.make({
      person: sam,
      activity: [{ date: '2026-12-21', activeKcal: choice, steps: choice * 10 }],
      weights: [{ at: noon + (choice % 5), kg: 65 + choice / 10 }],
    }),
  }),
  SetTimeZone: ({ choice }) => ({
    write: SetTimeZone.make({ person: sam, timeZone: choice % 2 === 0 ? 'America/New_York' : 'Europe/Paris' }),
  }),
  AddShoppingItem: ({ choice, fresh }) => ({
    write: AddShoppingItem.make({ person: sam, itemId: fresh, name: pick(NEEDS, choice) ?? 'Cod', quantity: null }),
  }),
  CheckShoppingItem: onItem(({ checked, id }, { choice }) => ({
    write: CheckShoppingItem.make({ person: sam, itemId: id, checked: choice % 4 === 3 ? checked : !checked }),
  })),
  // One line, those that are ticked, or all of them.
  RemoveShoppingItems: onItem(({ id }, { choice, shopping: { items } }) => {
    const listed = choice % 3 === 1 ? Arr.filter(items, ({ checked }) => checked) : items;
    const itemIds = choice % 3 === 0 ? [id] : Arr.map(listed, (item) => item.id);
    return itemIds.length === 0 ? null : { write: RemoveShoppingItems.make({ person: sam, itemIds }) };
  }),
  ChangePantry: ({ choice }) => {
    const [add, remove] = choice % 2 === 0 ? [[' Salt', 'cod'], []] : [['milk'], ['salt']];
    return { write: ChangePantry.make({ person: sam, add: Arr.take(add, 1 + (choice % 3)), remove }) };
  },
  // For a planned meal, another in its place, a week, then a cooking session.
  StockUp: ({ choice }) => ({
    write: StockUp.make({
      person: sam,
      lines: Arr.map(Arr.drop(NEEDS, choice % 4), (name) => ({
        name,
        quantity: `${choice}`,
        alternative: null,
        usedFor: choice % 4 === 3 ? 'Fish pie' : null,
      })),
      plannedFor:
        choice % 4 === 3
          ? null
          : { date: '2026-12-21', mealType: 'dinner', title: choice % 4 === 0 ? 'Lentils' : `Plan ${choice}` },
      batchId: choice % 4 === 3 ? 'b-1' : null,
      weekId: choice % 4 === 2 ? 'w-1' : null,
    }),
  }),
  PinFavorite: ({ choice, fresh }) => ({
    write: PinFavorite.make({ person: sam, favorite: { ...copyOf(`Pinned ${choice}`), id: fresh } }),
  }),
  RetouchFavorite: onFavorite(({ id }, { choice }) => ({
    write: RetouchFavorite.make({ person: sam, favoriteId: id, title: `Retouched ${choice}` }),
  })),
  UnpinFavorite: onFavorite(({ id }) => ({ write: UnpinFavorite.make({ person: sam, favoriteId: id }) })),
  UseFavorite: onFavorite(({ id, uses }) => ({ write: UseFavorite.make({ person: sam, favoriteId: id }), uses })),
};

export const tags = Rec.keys(draftOf);
