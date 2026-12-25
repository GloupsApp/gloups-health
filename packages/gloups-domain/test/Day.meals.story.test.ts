import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';

import { AddFoods, FoodsAdded } from '../src/Day/AddFoods.command.ts';
import { ConfirmCooking, CookingConfirmed } from '../src/Day/ConfirmCooking.command.ts';
import { ConfirmMealItem, MealItemConfirmed } from '../src/Day/ConfirmMealItem.command.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { DayId } from '../src/Day/Day.id.ts';
import { DaySheet } from '../src/Day/DaySheet.view.ts';
import { EditMeal, MealEdited } from '../src/Day/EditMeal.command.ts';
import { ItemNotFound } from '../src/Day/ItemNotFound.rejection.ts';
import { LastItem } from '../src/Day/LastItem.rejection.ts';
import { LogMeal, MealLogged } from '../src/Day/LogMeal.command.ts';
import { newMeal, saidOf } from '../src/Day/Meal.ts';
import { MealNotFound } from '../src/Day/MealNotFound.rejection.ts';
import { MealMovedAway, MoveMeal } from '../src/Day/MoveMeal.command.ts';
import { MealRemoved, RemoveMeal } from '../src/Day/RemoveMeal.command.ts';
import { MealItemRemoved, RemoveMealItem } from '../src/Day/RemoveMealItem.command.ts';
import { MealRescaled, NothingMeasured, RescaleMeal } from '../src/Day/RescaleMeal.command.ts';
import { MealItemResized, ResizeMealItem } from '../src/Day/ResizeMealItem.command.ts';
import { EatenShareSet, SetEatenShare } from '../src/Day/SetEatenShare.command.ts';
import { MealSplit, SplitMeal, WholeMeal } from '../src/Day/SplitMeal.command.ts';
import { AlternativeNotFound, MealItemSwapped, SwapMealItem } from '../src/Day/SwapMealItem.command.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { totalsOf } from '../src/rules/meal.ts';
import {
  asAlex,
  asSam,
  chicken,
  day,
  food,
  logged,
  lunch,
  lunchLogged,
  monday,
  noon,
  other,
  portion,
  rice,
  story,
  tuesday,
} from './Day.fixtures.ts';

const [riceLine, chickenLine] = lunchLogged.meal.items;
if (riceLine === undefined || chickenLine === undefined) expect.unreachable('the lunch has two foods');

const byHand = {
  day: monday,
  mealId: 'm-1',
  eatenAt: noon,
  mealType: 'lunch',
  source: 'manual',
  title: 'Rice',
  spread: 0,
  photos: [],
  items: [rice],
} as const;

const on = { day: monday, mealId: 'm-1' } as const;
const rices = { ...on, itemId: 'm-1.0' } as const;

/** What a line is after a scale or a share, its first figures kept. */
const moved = (line: typeof riceLine, change: Partial<typeof riceLine.portion>) => ({
  ...line,
  portion: { ...line.portion, ...change },
  unscaled: { portion: line.portion, alternatives: line.alternatives },
});

describe('LogMeal', () => {
  it.effect('logs a meal under the names the phone gave it, once', () =>
    story(
      asSam,
      Story.when(LogMeal.make(byHand)),
      Story.then(
        day,
        MealLogged.make({
          meal: {
            id: 'm-1',
            eatenAt: noon,
            mealType: 'lunch',
            source: 'manual',
            title: 'Rice',
            spread: 0,
            model: null,
            scale: null,
            scaleFactor: 1,
            eatenShare: 1,
            photos: [],
            items: [{ ...rice, id: 'm-1.0', unscaled: null }],
            nextLine: 1,
          },
        }),
      ),
      // Its receipt is gone, and the phone sends it again.
      Story.when(LogMeal.make(byHand)),
      Story.then(day),
      Story.view(DaySheet, day, (sheet) => {
        expect(Arr.map(sheet.meals, totalsOf)).toMatchObject([{ totalKcal: 180, kcalLow: 180, kcalHigh: 180 }]);
      }),
    ),
  );

  it.effect('keeps the photos sent for that meal, and refuses any other', () =>
    story(
      asSam,
      Story.when(LogMeal.make({ ...byHand, photos: ['sam/m-1/0.jpg'] })),
      Story.then(day, MealLogged.make({ meal: newMeal({ ...lunch, source: 'manual', title: 'Rice', spread: 0, model: null, scale: null, foods: [rice] }) })),
      Story.when(LogMeal.make({ ...byHand, mealId: 'm-2', photos: ['alex/m-2/0.jpg'] })),
      Story.rejected(NotYours.make()),
      Story.when(LogMeal.make({ ...byHand, mealId: 'm-2', photos: ['sam/m-1/0.jpg'] })),
      Story.rejected(NotYours.make()),
    ),
  );

  it.effect('refuses anyone but the owner, and a day nothing would find again', () =>
    story(
      asAlex,
      Story.when(LogMeal.make(byHand)),
      Story.rejected(NotYours.make()),
      asSam,
      Story.when(LogMeal.make({ ...byHand, day: DayId.make('sam.2026-02-30') })),
      Story.rejected(NotYours.make()),
    ),
  );
});

describe('EditMeal', () => {
  it.effect('changes what is given and nothing else', () =>
    story(
      asSam,
      Story.given(day, lunchLogged),
      Story.when(EditMeal.make({ ...on, title: 'Curry' })),
      Story.then(day, MealEdited.make({ mealId: 'm-1', title: 'Curry', mealType: 'lunch', eatenAt: noon })),
      Story.when(EditMeal.make({ ...on, mealType: 'dinner', eatenAt: noon + 1 })),
      Story.then(day, MealEdited.make({ mealId: 'm-1', title: 'Curry', mealType: 'dinner', eatenAt: noon + 1 })),
      Story.state(day, (state) => {
        expect(state.meals).toMatchObject([{ title: 'Curry', mealType: 'dinner', eatenAt: noon + 1, spread: 0.1 }]);
      }),
      Story.when(EditMeal.make({ ...on, title: 'Curry' })),
      Story.then(day),
      Story.when(EditMeal.make({ ...on, mealId: 'gone', title: 'Curry' })),
      Story.rejected(MealNotFound.make()),
    ),
  );
});

describe('RemoveMeal', () => {
  it.effect('takes the meal out and says which photos go with it', () =>
    story(
      asSam,
      Story.given(day, lunchLogged),
      Story.when(RemoveMeal.make(on)),
      Story.then(day, MealRemoved.make({ mealId: 'm-1', photos: ['sam/m-1/0.jpg'], unread: [] })),
      Story.view(DaySheet, day, { meals: [] }),
      Story.when(RemoveMeal.make(on)),
      Story.then(day),
    ),
  );
});

describe('AddFoods', () => {
  it.effect('adds declared foods under the next names, never one given before', () =>
    story(
      asSam,
      Story.given(day, lunchLogged),
      Story.when(RemoveMealItem.make({ ...on, itemId: 'm-1.1' })),
      Story.then(day, MealItemRemoved.make({ mealId: 'm-1', itemId: 'm-1.1', said: saidOf(chicken), choice: false })),
      Story.when(AddFoods.make({ ...on, items: [{ name: 'Oil', hidden: false, portion: portion({ kcal: 90, quantity: 10 }) }] })),
      Story.then(
        day,
        FoodsAdded.make({
          mealId: 'm-1',
          readingId: null,
          items: [
            {
              id: 'm-1.2',
              name: 'Oil',
              hidden: false,
              confidence: 1,
              alternatives: [],
              portion: portion({ kcal: 90, quantity: 10 }),
              unscaled: null,
            },
          ],
          nextLine: 3,
        }),
      ),
      Story.state(day, (state) => {
        expect(state.meals).toMatchObject([{ items: [{ id: 'm-1.0' }, { id: 'm-1.2' }], nextLine: 3 }]);
      }),
      Story.when(AddFoods.make({ ...on, mealId: 'gone', items: [rice] })),
      Story.rejected(MealNotFound.make()),
    ),
  );
});

describe('ResizeMealItem', () => {
  it.effect('scales the food with its quantity, and keeps what was said before', () =>
    story(
      asSam,
      Story.given(day, lunchLogged),
      Story.when(ResizeMealItem.make({ ...rices, quantity: 150 })),
      Story.then(
        day,
        MealItemResized.make({
          mealId: 'm-1',
          itemId: 'm-1.0',
          item: {
            ...riceLine,
            portion: { ...riceLine.portion, quantity: 150, grams: 150, kcal: 270, proteinG: 15, carbG: 30, fatG: 7.5, fiberG: 3 },
          },
          said: saidOf(rice),
          choice: false,
        }),
      ),
      Story.when(ResizeMealItem.make({ ...rices, quantity: 150, unit: 'g' })),
      Story.then(day),
      Story.when(ResizeMealItem.make({ ...rices, itemId: 'm-1.9', quantity: 1 })),
      Story.rejected(ItemNotFound.make()),
      Story.when(ResizeMealItem.make({ ...rices, mealId: 'gone', quantity: 1 })),
      Story.rejected(MealNotFound.make()),
    ),
  );

  it.effect('says the same portion in another unit without touching what it brings', () =>
    story(
      asSam,
      Story.given(day, lunchLogged),
      Story.when(ResizeMealItem.make({ ...rices, quantity: 1, unit: 'bol', choice: true })),
      Story.then(
        day,
        MealItemResized.make({
          mealId: 'm-1',
          itemId: 'm-1.0',
          item: { ...riceLine, portion: { ...riceLine.portion, quantity: 1, unit: 'bol' } },
          said: saidOf(rice),
          choice: true,
        }),
      ),
    ),
  );
});

describe('SwapMealItem', () => {
  const apple = food({ name: 'Apple', kcal: 95, alternatives: [other({ name: 'Nectarine', kcal: 63 })] });

  it.effect('takes another food the model offered, and leaves the way back', () =>
    story(
      asSam,
      Story.given(day, logged(apple)),
      Story.when(SwapMealItem.make({ ...rices, name: 'Nectarine' })),
      Story.then(
        day,
        MealItemSwapped.make({
          mealId: 'm-1',
          itemId: 'm-1.0',
          item: {
            id: 'm-1.0',
            name: 'Nectarine',
            hidden: false,
            confidence: 1,
            portion: { ...portion({ kcal: 63 }), proteinG: 1, carbG: 15, fatG: 0.5, fiberG: 2.4 },
            alternatives: [
              { name: 'Apple', kcal: 95, proteinG: 10, carbG: 20, fatG: 5, fiberG: 2, alcoholG: 0 },
            ],
            unscaled: null,
          },
          said: saidOf(apple),
          choice: false,
        }),
      ),
      Story.when(SwapMealItem.make({ ...rices, name: 'Nectarine' })),
      Story.then(day),
      Story.when(SwapMealItem.make({ ...rices, name: 'Pear' })),
      Story.rejected(AlternativeNotFound.make()),
      Story.when(SwapMealItem.make({ ...rices, itemId: 'm-1.9', name: 'Pear' })),
      Story.rejected(ItemNotFound.make()),
      Story.when(SwapMealItem.make({ ...rices, mealId: 'gone', name: 'Pear' })),
      Story.rejected(MealNotFound.make()),
    ),
  );
});

describe('ConfirmMealItem', () => {
  it.effect('takes the doubt off a food, and leaves its calories', () =>
    story(
      asSam,
      Story.given(day, logged(food({ name: 'Something', kcal: 210, confidence: 0.3 }))),
      Story.when(ConfirmMealItem.make(rices)),
      Story.then(day, MealItemConfirmed.make({ mealId: 'm-1', itemId: 'm-1.0' })),
      Story.state(day, (state) => {
        expect(state.meals).toMatchObject([{ items: [{ confidence: 1, portion: { kcal: 210 } }] }]);
      }),
      Story.when(ConfirmMealItem.make(rices)),
      Story.then(day),
      Story.when(ConfirmMealItem.make({ ...rices, itemId: 'm-1.9' })),
      Story.rejected(ItemNotFound.make()),
      Story.when(ConfirmMealItem.make({ ...rices, mealId: 'gone' })),
      Story.rejected(MealNotFound.make()),
    ),
  );
});

describe('RemoveMealItem', () => {
  it.effect('drops a food, but never the last one', () =>
    story(
      asSam,
      Story.given(day, lunchLogged),
      Story.when(RemoveMealItem.make({ ...rices, choice: true })),
      Story.then(day, MealItemRemoved.make({ mealId: 'm-1', itemId: 'm-1.0', said: saidOf(rice), choice: true })),
      Story.when(RemoveMealItem.make({ ...on, itemId: 'm-1.1' })),
      Story.rejected(LastItem.make()),
      Story.when(RemoveMealItem.make(rices)),
      Story.rejected(ItemNotFound.make()),
      Story.when(RemoveMealItem.make({ ...rices, mealId: 'gone' })),
      Story.rejected(MealNotFound.make()),
    ),
  );
});

describe('SplitMeal', () => {
  const split = { ...on, itemIds: ['m-1.1'], newMealId: 'm-2' } as const;

  it.effect('makes a meal of the foods pulled out, and a removal after it keeps every line once', () =>
    story(
      asSam,
      Story.given(day, logged(rice, chicken, food({ name: 'Flan', kcal: 200 }))),
      Story.when(SplitMeal.make({ ...split, itemIds: ['m-1.2', 'm-1.1', 'm-1.9', 'm-1.1'] })),
      Story.then(
        day,
        MealSplit.make({
          mealId: 'm-1',
          // Those it had, once each.
          itemIds: ['m-1.1', 'm-1.2'],
          meal: newMeal({
            ...lunch,
            id: 'm-2',
            eatenAt: noon + 60_000,
            title: 'Chicken',
            scale: null,
            photos: [],
            foods: [chicken, food({ name: 'Flan', kcal: 200 })],
          }),
        }),
      ),
      Story.when(RemoveMealItem.make({ day: monday, mealId: 'm-2', itemId: 'm-2.0' })),
      Story.then(day, MealItemRemoved.make({ mealId: 'm-2', itemId: 'm-2.0', said: saidOf(chicken), choice: false })),
      Story.view(DaySheet, day, (sheet) => {
        const left = Arr.flatMap(sheet.meals, (meal) => Arr.map(meal.items, ({ id, name }) => ({ id, name })));
        expect(left).toEqual([
          { id: 'm-1.0', name: 'Rice' },
          { id: 'm-2.1', name: 'Flan' },
        ]);
      }),
      // Sent again after its receipt is gone.
      Story.when(SplitMeal.make({ ...split, itemIds: ['m-1.0'] })),
      Story.then(day),
    ),
  );

  it.effect('refuses a split that takes nothing, or everything', () =>
    story(
      asSam,
      Story.given(day, lunchLogged),
      Story.when(SplitMeal.make({ ...split, itemIds: [] })),
      Story.rejected(ItemNotFound.make()),
      Story.when(SplitMeal.make({ ...split, itemIds: ['m-1.9'] })),
      Story.rejected(ItemNotFound.make()),
      Story.when(SplitMeal.make({ ...split, itemIds: ['m-1.0', 'm-1.1'] })),
      Story.rejected(WholeMeal.make()),
      Story.when(SplitMeal.make({ ...split, mealId: 'gone' })),
      Story.rejected(MealNotFound.make()),
    ),
  );
});

describe('RescaleMeal and SetEatenShare', () => {
  const smaller = { kcal: 130, proteinG: 7.2, carbG: 14.4, fatG: 3.6, fiberG: 1.4 };

  it.effect('argues with what the photo was measured against, whatever was said before', () =>
    story(
      asSam,
      Story.given(day, logged(rice)),
      Story.when(RescaleMeal.make({ ...on, size: 'smaller' })),
      Story.then(day, MealRescaled.make({ mealId: 'm-1', scaleFactor: 0.72, items: [moved(riceLine, smaller)] })),
      Story.when(RescaleMeal.make({ ...on, size: 'smaller' })),
      Story.then(day),
      Story.when(RescaleMeal.make({ ...on, size: 'asIs' })),
      Story.then(day, MealRescaled.make({ mealId: 'm-1', scaleFactor: 1, items: [riceLine] })),
      Story.when(RescaleMeal.make({ ...on, mealId: 'gone', size: 'asIs' })),
      Story.rejected(MealNotFound.make()),
    ),
  );

  it.effect('has nothing to argue with when nothing was measured', () =>
    story(
      asSam,
      Story.given(day, MealLogged.make({ meal: newMeal({ ...lunch, scale: null, foods: [rice] }) })),
      Story.when(RescaleMeal.make({ ...on, size: 'smaller' })),
      Story.rejected(NothingMeasured.make()),
    ),
  );

  it.effect('counts only what was eaten, and half left is half however often it is said', () =>
    story(
      asSam,
      Story.given(day, logged(rice)),
      Story.when(SetEatenShare.make({ ...on, share: 'halfLeft' })),
      Story.then(
        day,
        EatenShareSet.make({
          mealId: 'm-1',
          eatenShare: 0.5,
          items: [
            moved(riceLine, { quantity: 50, grams: 50, kcal: 90, proteinG: 5, carbG: 10, fatG: 2.5, fiberG: 1 }),
          ],
        }),
      ),
      Story.when(SetEatenShare.make({ ...on, share: 'halfLeft' })),
      Story.then(day),
      Story.when(SetEatenShare.make({ ...on, share: 'all' })),
      Story.then(day, EatenShareSet.make({ mealId: 'm-1', eatenShare: 1, items: [riceLine] })),
      Story.when(SetEatenShare.make({ ...on, mealId: 'gone', share: 'all' })),
      Story.rejected(MealNotFound.make()),
    ),
  );
});

describe('a meal told both of its scale and of what was left', () => {
  /** 180 kcal, times 0.72, times a half. */
  const both = moved(riceLine, { quantity: 50, grams: 50, kcal: 65, proteinG: 3.6, carbG: 7.2, fatG: 1.8, fiberG: 0.7 });
  const smaller = MealRescaled.make({
    mealId: 'm-1',
    scaleFactor: 0.72,
    items: [moved(riceLine, { kcal: 130, proteinG: 7.2, carbG: 14.4, fatG: 3.6, fiberG: 1.4 })],
  });
  const halfAgain = MealRescaled.make({
    mealId: 'm-1',
    scaleFactor: 1,
    items: [moved(riceLine, { quantity: 50, grams: 50, kcal: 90, proteinG: 5, carbG: 10, fatG: 2.5, fiberG: 1 })],
  });

  it.effect('counts the same whichever is said first, and as at first once both are taken back', () =>
    story(
      asSam,
      Story.given(day, logged(rice)),
      Story.when(RescaleMeal.make({ ...on, size: 'smaller' })),
      Story.then(day, smaller),
      Story.when(SetEatenShare.make({ ...on, share: 'halfLeft' })),
      Story.then(day, EatenShareSet.make({ mealId: 'm-1', eatenShare: 0.5, items: [both] })),
      Story.when(RescaleMeal.make({ ...on, size: 'asIs' })),
      Story.then(day, halfAgain),
      Story.when(RescaleMeal.make({ ...on, size: 'smaller' })),
      Story.then(day, MealRescaled.make({ mealId: 'm-1', scaleFactor: 0.72, items: [both] })),
      Story.when(RescaleMeal.make({ ...on, size: 'asIs' })),
      Story.then(day, halfAgain),
      Story.when(SetEatenShare.make({ ...on, share: 'all' })),
      Story.then(day, EatenShareSet.make({ mealId: 'm-1', eatenShare: 1, items: [riceLine] })),
    ),
  );
});

describe('ConfirmCooking', () => {
  const oil = food({ name: 'Oil', kcal: 90, hidden: true });

  it.effect('takes the assumed fat out when there was none', () =>
    story(
      asSam,
      Story.given(day, logged(rice, oil)),
      Story.when(ConfirmCooking.make({ ...on, fat: false })),
      Story.then(day, CookingConfirmed.make({ mealId: 'm-1', fat: false, said: [saidOf(oil)] })),
      Story.state(day, (state) => {
        expect(state.meals).toMatchObject([{ items: [{ name: 'Rice' }] }]);
      }),
      // Nothing is assumed any more.
      Story.when(ConfirmCooking.make({ ...on, fat: true })),
      Story.then(day),
    ),
  );

  it.effect('keeps the fat, no longer as a guess, when there was some', () =>
    story(
      asSam,
      Story.given(day, logged(rice, oil)),
      Story.when(ConfirmCooking.make({ ...on, fat: true })),
      Story.then(day, CookingConfirmed.make({ mealId: 'm-1', fat: true, said: [] })),
      Story.state(day, (state) => {
        expect(state.meals).toMatchObject([{ items: [{ hidden: false }, { name: 'Oil', hidden: false }] }]);
      }),
    ),
  );

  it.effect('never leaves a meal without a food', () =>
    story(
      asSam,
      Story.given(day, logged(oil)),
      Story.when(ConfirmCooking.make({ ...on, fat: false })),
      Story.rejected(LastItem.make()),
      Story.when(ConfirmCooking.make({ ...on, mealId: 'gone', fat: false })),
      Story.rejected(MealNotFound.make()),
    ),
  );
});

describe('MoveMeal', () => {
  const move = { from: monday, to: tuesday, mealId: 'm-1', eatenAt: noon + 86_400_000, mealType: 'dinner' } as const;
  const arrived = MealLogged.make({
    meal: { ...lunchLogged.meal, eatenAt: noon + 86_400_000, mealType: 'dinner' },
  });

  it.effect('leaves one day for another, whole, and keeps its photos', () =>
    story(
      asSam,
      Story.given(day, lunchLogged),
      Story.when(MoveMeal.make(move)),
      Story.then(day, MealMovedAway.make({ mealId: 'm-1', to: tuesday, unread: [] })),
      Story.then(Day.ref(tuesday), arrived),
      Story.view(DaySheet, day, { meals: [] }),
      Story.view(DaySheet, Day.ref(tuesday), (sheet) => {
        expect(sheet.meals).toMatchObject([{ id: 'm-1', photos: ['sam/m-1/0.jpg'], nextLine: 2 }]);
      }),
      // Sent again after its receipt is gone: it has already arrived.
      Story.when(MoveMeal.make(move)),
      Story.then(day),
      Story.then(Day.ref(tuesday)),
      Story.when(MoveMeal.make({ ...move, mealId: 'gone' })),
      Story.rejected(MealNotFound.make()),
    ),
  );

  it.effect('stays on its day when it is moved to the same one', () =>
    story(
      asSam,
      Story.given(day, lunchLogged),
      Story.when(MoveMeal.make({ ...move, to: monday })),
      Story.then(day, MealMovedAway.make({ mealId: 'm-1', to: monday, unread: [] }), arrived),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.meals).toHaveLength(1);
      }),
    ),
  );

  it.effect("refuses to take a meal from someone else's day, or to put one there", () =>
    story(
      asSam,
      Story.given(day, lunchLogged),
      Story.when(MoveMeal.make({ ...move, to: DayId.make('alex.2026-12-22') })),
      Story.rejected(NotYours.make()),
      asAlex,
      Story.when(MoveMeal.make({ ...move, to: DayId.make('alex.2026-12-22') })),
      Story.rejected(NotYours.make()),
    ),
  );
});

describe('every command on a meal', () => {
  it.effect('refuses anyone but its owner', () =>
    story(
      asAlex,
      Story.given(day, lunchLogged),
      Story.when(EditMeal.make({ ...on, title: 'Mine' })),
      Story.rejected(NotYours.make()),
      Story.when(RemoveMeal.make(on)),
      Story.rejected(NotYours.make()),
      Story.when(AddFoods.make({ ...on, items: [rice] })),
      Story.rejected(NotYours.make()),
      Story.when(ResizeMealItem.make({ ...rices, quantity: 1 })),
      Story.rejected(NotYours.make()),
      Story.when(SwapMealItem.make({ ...rices, name: 'Pear' })),
      Story.rejected(NotYours.make()),
      Story.when(ConfirmMealItem.make(rices)),
      Story.rejected(NotYours.make()),
      Story.when(RemoveMealItem.make(rices)),
      Story.rejected(NotYours.make()),
      Story.when(SplitMeal.make({ ...on, itemIds: ['m-1.0'], newMealId: 'm-2' })),
      Story.rejected(NotYours.make()),
      Story.when(RescaleMeal.make({ ...on, size: 'smaller' })),
      Story.rejected(NotYours.make()),
      Story.when(SetEatenShare.make({ ...on, share: 'halfLeft' })),
      Story.rejected(NotYours.make()),
      Story.when(ConfirmCooking.make({ ...on, fat: true })),
      Story.rejected(NotYours.make()),
    ),
  );
});
