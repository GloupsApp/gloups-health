import * as Domain from '@alchemy.run/domain';
import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { AddFoods } from '../src/Day/AddFoods.command.ts';
import { ConfirmCooking, CookingConfirmed } from '../src/Day/ConfirmCooking.command.ts';
import { ConfirmMealItem } from '../src/Day/ConfirmMealItem.command.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { DaySheet } from '../src/Day/DaySheet.view.ts';
import { EditMeal } from '../src/Day/EditMeal.command.ts';
import { LogMeal } from '../src/Day/LogMeal.command.ts';
import { saidOf } from '../src/Day/Meal.ts';
import { MealMovedAway } from '../src/Day/MoveMeal.command.ts';
import { MealCorrected } from '../src/Day/RecordEstimate.command.ts';
import { RemoveMeal } from '../src/Day/RemoveMeal.command.ts';
import { MealItemRemoved, RemoveMealItem } from '../src/Day/RemoveMealItem.command.ts';
import { MealItemResized, ResizeMealItem } from '../src/Day/ResizeMealItem.command.ts';
import { SetEatenShare } from '../src/Day/SetEatenShare.command.ts';
import { SplitMeal } from '../src/Day/SplitMeal.command.ts';
import { MealItemSwapped, SwapMealItem } from '../src/Day/SwapMealItem.command.ts';
import { Habits } from '../src/Journal/Habits.view.ts';
import { personalRecord } from '../src/Journal/personal-record.ts';
import { addDays, DAY_MS } from '../src/rules/calendar.ts';
import { frequentMeals } from '../src/rules/habits.ts';
import { removalCorrection, totalsOf } from '../src/rules/meal.ts';
import { chicken, day, food, monday, noon, other, portion, rice, sam, tuesday } from './Day.fixtures.ts';
import { eaten, handlers, Journal, noonOn, story } from './Journal.fixtures.ts';

const line = (of: typeof rice, id: string) => ({ ...of, id, unscaled: null });
const butter = food({ name: 'Butter', kcal: 70, hidden: true, confidence: 0.4 });
const logged = Story.given(day, ...eaten({ id: 'm-1', eatenAt: noon, foods: [rice, chicken, butter, food({ name: 'Bread', kcal: 90 })] }));
const resizedTo = (to: { readonly quantity: number; readonly unit?: string }, choice = false) =>
  MealItemResized.make({
    mealId: 'm-1',
    itemId: 'm-1.0',
    item: line({ ...rice, portion: { ...rice.portion, ...to } }, 'm-1.0'),
    said: saidOf(rice),
    choice,
  });
const learned = (fixes: readonly unknown[], corrections: readonly string[] = []) =>
  Story.view(Habits, sam, (habits) => {
    const record = personalRecord(habits, 'Europe/Paris');
    expect([record.fixes, record.corrections]).toEqual([fixes, corrections]);
  });
const neverThere = (name: string) => ({ name, unit: 'g', saidQuantity: 100, realQuantity: 0 });

describe('Habits, the meals', () => {
  it.live('are what their days show, whatever was done to them', () =>
    Effect.gen(function* () {
      const days = yield* Day;
      const sheets = yield* DaySheet;
      const habits = yield* Habits;
      const pear = food({ name: 'Apple', kcal: 80, alternatives: [other({ name: 'Pear', kcal: 90 })] });
      const meal = { day: monday, mealId: 'm-1' } as const;
      const plain = { eatenAt: noon, mealType: 'lunch', source: 'manual', spread: 0, photos: [] } as const;
      yield* days.send(LogMeal.make({ ...meal, ...plain, title: 'Rice', items: [rice, chicken, butter, pear] }));
      yield* days.send(LogMeal.make({ ...meal, ...plain, mealId: 'm-2', title: 'Soup', items: [rice] }));
      yield* days.send(EditMeal.make({ ...meal, title: 'Rice bowl', mealType: 'dinner', eatenAt: noon + 60_000 }));
      yield* days.send(AddFoods.make({ ...meal, items: [{ name: 'Egg', hidden: false, portion: portion({ kcal: 90 }) }] }));
      yield* days.send(ResizeMealItem.make({ ...meal, itemId: 'm-1.0', quantity: 150 }));
      yield* days.send(SwapMealItem.make({ ...meal, itemId: 'm-1.3', name: 'Pear' }));
      yield* days.send(SetEatenShare.make({ ...meal, share: 'halfLeft' }));
      yield* days.send(SplitMeal.make({ ...meal, itemIds: ['m-1.4'], newMealId: 'm-3' }));
      yield* days.send(ConfirmCooking.make({ ...meal, fat: false }));
      yield* days.send(RemoveMealItem.make({ ...meal, itemId: 'm-1.1' }));
      yield* days.send(ConfirmMealItem.make({ ...meal, itemId: 'm-1.0' }));
      const written = yield* days.send(RemoveMeal.make({ day: monday, mealId: 'm-2' }));

      const sheet = yield* sheets.get(day, { atLeast: written }).pipe(Effect.map(Option.getOrThrow));
      const { meals } = yield* habits.get(sam, { atLeast: written }).pipe(Effect.map(Option.getOrThrow));
      const foods = (shown: readonly (typeof sheet.meals)[number][]) =>
        Arr.map(shown, ({ eatenAt, id, items, mealType, title }) => ({
          id,
          title,
          mealType,
          eatenAt,
          items: Arr.map(items, ({ name, portion: held }) => ({ name, portion: held })),
        }));
      expect(foods(meals)).toEqual(foods(Arr.reverse(sheet.meals)));
      expect(Arr.map(meals, ({ id, items }) => [id, ...Arr.map(items, ({ name }) => name)])).toEqual([
        ['m-3', 'Egg'],
        ['m-1', 'Rice', 'Pear'],
      ]);
    }).pipe(
      Effect.provideService(CurrentPerson, { personId: sam }),
      Effect.provide(Journal.layer(handlers).pipe(Layer.provide(Domain.InMemory))),
    ),
  );

  it.effect('leave the photos and the alternatives on the day, which nobody reads here', () =>
    story(
      Story.given(
        day,
        ...eaten({
          id: 'm-1',
          eatenAt: noon,
          photos: ['sam/m-1/0.jpg'],
          foods: [{ ...rice, alternatives: [other({ name: 'Couscous', kcal: 170 })] }],
        }),
      ),
      Story.view(Habits, sam, ({ meals }) => {
        expect(meals).toMatchObject([{ date: '2026-12-21', photos: [], items: [{ name: 'Rice', alternatives: [] }] }]);
      }),
    ),
  );

  it.effect('keep a meal moved to another day, whichever of the two days is heard of first', () => {
    const left = Story.given(day, MealMovedAway.make({ mealId: 'm-1', to: tuesday, unread: [] }));
    const arrived = Story.given(Day.ref(tuesday), ...eaten({ id: 'm-1', eatenAt: noon + DAY_MS }));
    const isOnTuesday = Story.view(Habits, sam, ({ meals }) => {
      expect(Arr.map(meals, ({ date, id }) => [date, id])).toEqual([['2026-12-22', 'm-1']]);
    });
    return Effect.all([story(logged, left, arrived, isOnTuesday), story(logged, arrived, left, isOnTuesday)], {
      concurrency: 1,
    });
  });

  it.effect('are what the shortcuts of the app and the prompts read', () =>
    story(
      Story.given(
        day,
        ...eaten({ id: 'm-1', eatenAt: noon, title: 'Rice' }, { id: 'm-2', eatenAt: noon + 60_000, title: 'rice' }),
      ),
      Story.view(Habits, sam, (habits) => {
        const recent = Arr.map(habits.meals, (meal) => ({ ...meal, ...totalsOf(meal) }));
        expect(frequentMeals(recent, 4)).toEqual([{ id: 'm-2', title: 'rice', totalKcal: 180, times: 2 }]);
        const item = { name: 'Rice', quantity: 100, unit: 'g', kcal: 180, proteinG: 10, carbG: 20, fatG: 5, fiberG: 2 };
        expect(personalRecord(habits, 'Asia/Tokyo')).toEqual({
          timeZone: 'Asia/Tokyo',
          corrections: [],
          fixes: [],
          meals: [
            { title: 'rice', items: [item] },
            { title: 'Rice', items: [item] },
          ],
        });
      }),
    ),
  );
});

describe('Habits, what was put right', () => {
  it.effect('counts another quantity, and neither the same portion in other words nor a tip taken', () =>
    story(
      logged,
      Story.given(day, resizedTo({ quantity: 1, unit: 'bowl' }), resizedTo({ quantity: 60 }, true)),
      learned([]),
      Story.given(day, resizedTo({ quantity: 60 })),
      learned([{ name: 'Rice', unit: 'g', saidQuantity: 100, realQuantity: 60 }]),
    ),
  );

  it.effect('learns nothing from a portion of nothing', () =>
    story(
      logged,
      Story.given(
        day,
        MealItemResized.make({
          mealId: 'm-1',
          itemId: 'm-1.0',
          item: line(rice, 'm-1.0'),
          said: saidOf({ ...rice, portion: portion({ kcal: 0, quantity: 0 }) }),
          choice: false,
        }),
      ),
      learned([]),
    ),
  );

  it.effect('counts a food that was never there, in words too when the model was unsure of it', () => {
    const taken = (itemId: string, of: typeof rice, choice = false) =>
      Story.given(day, MealItemRemoved.make({ mealId: 'm-1', itemId, said: saidOf(of), choice }));
    return story(
      logged,
      taken('m-1.1', chicken, true),
      learned([]),
      taken('m-1.0', rice),
      learned([neverThere('Rice')]),
      Story.advance('1 minute'),
      taken('m-1.2', butter),
      learned([neverThere('Butter'), neverThere('Rice')], ["Il n'y avait pas de « Butter », ne le compte pas."]),
    );
  });

  it.effect('counts the fat that was never there, and nothing when there was some', () =>
    story(
      logged,
      Story.given(day, CookingConfirmed.make({ mealId: 'm-1', fat: true, said: [] })),
      learned([]),
      Story.given(day, CookingConfirmed.make({ mealId: 'm-1', fat: false, said: [saidOf(butter)] })),
      learned([neverThere('Butter')]),
    ),
  );

  it.effect('says what a food really was, and what the person said, the latest first', () => {
    const swapped = (choice: boolean) =>
      MealItemSwapped.make({
        mealId: 'm-1',
        itemId: 'm-1.0',
        item: line({ ...rice, name: 'Quinoa' }, 'm-1.0'),
        said: saidOf(rice),
        choice,
      });
    return story(
      logged,
      Story.given(day, swapped(true)),
      learned([]),
      Story.given(day, swapped(false)),
      Story.advance('1 minute'),
      Story.given(
        day,
        MealCorrected.make({
          mealId: 'm-1',
          readingId: null,
          words: 'It was a small bowl',
          title: 'Rice',
          mealType: 'lunch',
          spread: 0,
          items: [line(rice, 'm-1.3')],
          nextLine: 4,
        }),
      ),
      learned([], ['It was a small bowl', 'Ce qui ressemblait à « Rice » était en fait « Quinoa ».']),
    );
  });
});

describe('Habits, over the years', () => {
  it.live('keep what was put right in the order it was, when an import brings the days in another', () =>
    Effect.gen(function* () {
      const days = yield* Day;
      const habits = yield* Habits;
      const bring = Effect.fnUntraced(function* (date: string, name: string) {
        const said = saidOf({ ...butter, name });
        const at = DateTime.makeUnsafe(noonOn(date));
        const events = [
          ...eaten({ id: name, eatenAt: noonOn(date) }),
          MealItemRemoved.make({ mealId: name, itemId: 'gone', said, choice: false }),
        ];
        const written = yield* days.import(
          dayOf(sam, date),
          Arr.map(events, (event) => ({ event, at })),
          { commandId: `import:${date}` },
        );
        return yield* habits.get(sam, { atLeast: written }).pipe(Effect.map(Option.getOrThrow));
      });
      yield* bring('2026-06-02', 'Second');
      yield* bring('2026-06-03', 'Third');
      const { corrections, fixes, meals } = yield* bring('2026-06-01', 'First');
      const order = ['Third', 'Second', 'First'];
      expect(Arr.map(meals, ({ id }) => id)).toEqual(order);
      expect(Arr.map(fixes, ({ name }) => name)).toEqual(order);
      expect(Arr.map(corrections, ({ text }) => text)).toEqual(Arr.map(order, removalCorrection));
    }).pipe(Effect.provide(Journal.layer(handlers).pipe(Layer.provide(Domain.InMemory)))),
  );

  it.effect('keep the latest 120 meals, 60 fixes and 5 corrections out of 500 meals, in whatever order days come', () => {
    const dates = Arr.makeBy(100, (index) => addDays('2026-12-21', -index));
    // Every third day first, then the ones between: an import brings them in no order.
    const shuffled = Arr.flatMap([2, 0, 1], (rest) => Arr.filter(dates, (_, index) => index % 3 === rest));
    const name = (date: string, place: number) => `${date}.${place}`;
    const logDay = (date: string) =>
      Story.given(
        Day.ref(dayOf(sam, date)),
        ...eaten(...Arr.makeBy(5, (place) => ({ id: name(date, place), eatenAt: noonOn(date) + place }))),
      );
    const putRight = (date: string) => [
      Story.advance('1 minute'),
      Story.given(
        Day.ref(dayOf(sam, date)),
        MealItemRemoved.make({
          mealId: name(date, 0),
          itemId: 'gone',
          said: saidOf({ ...butter, name: date }),
          choice: false,
        }),
      ),
    ];
    return story(
      ...Arr.map(shuffled, logDay),
      ...Arr.flatMap(Arr.reverse(dates), putRight),
      Story.view(Habits, sam, ({ corrections, fixes, meals }) => {
        expect(Arr.map(meals, ({ id }) => id)).toEqual(
          Arr.flatMap(Arr.take(dates, 24), (date) => Arr.map([4, 3, 2, 1, 0], (place) => name(date, place))),
        );
        expect(Arr.map(fixes, (fix) => fix.name)).toEqual(Arr.take(dates, 60));
        expect(corrections.length).toBe(5);
        expect(corrections[0]?.text).toContain('2026-12-21');
        expect(corrections[4]?.text).toContain('2026-12-17');
      }),
    );
  });
});
