import * as Domain from '@alchemy.run/domain';
import type * as Aggregate from '@alchemy.run/domain/Aggregate';
import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { type DayId, dayOf } from '../src/Day/Day.id.ts';
import { DaySheet } from '../src/Day/DaySheet.view.ts';
import { EstimateAsked } from '../src/Day/AskEstimate.command.ts';
import { PlanEaten } from '../src/Day/EatPlanned.command.ts';
import { LogMeal } from '../src/Day/LogMeal.command.ts';
import { saidOf } from '../src/Day/Meal.ts';
import { MealMovedAway } from '../src/Day/MoveMeal.command.ts';
import { FastNoted } from '../src/Day/NoteFast.command.ts';
import { HungerNoted } from '../src/Day/NoteHunger.command.ts';
import { MealPlanned } from '../src/Day/PlanMeal.command.ts';
import { MealRemoved } from '../src/Day/RemoveMeal.command.ts';
import { PlanRemoved } from '../src/Day/RemovePlan.command.ts';
import { MealItemResized } from '../src/Day/ResizeMealItem.command.ts';
import { ReadingRestarted } from '../src/Day/RestartReading.command.ts';
import { FoodSpotted, SpotFood } from '../src/Day/SpotFood.command.ts';
import { Habits } from '../src/Journal/Habits.view.ts';
import { MealHistory } from '../src/Journal/MealHistory.query.ts';
import { isMonthId, MonthId, monthIdOf } from '../src/Journal/Month.id.ts';
import { MonthBook } from '../src/Journal/MonthBook.view.ts';
import { Shelf } from '../src/Journal/Shelf.view.ts';
import { isWeekId, WeekId, weekIdOf } from '../src/Journal/Week.id.ts';
import { WeekPlan } from '../src/Journal/WeekPlan.view.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { PersonId } from '../src/Person.id.ts';
import { DAY_MS } from '../src/rules/calendar.ts';
import type { MealType } from '../src/rules/meal.ts';
import { planOf } from '../src/rules/planned.ts';
import { Session } from '../src/Session.middleware.ts';
import { Throttle } from '../src/Throttle.middleware.ts';
import { alex, asSam, chicken, day, food, monday, noon, portion, rice, sam, tuesday } from './Day.fixtures.ts';
import { DeleteDay, eaten, handlers, Journal, noonOn, story } from './Journal.fixtures.ts';

const december = monthIdOf(sam, '2026-12');
const unsure = food({ name: 'Sauce', kcal: 50, confidence: 0.4 });

const on = (id: DayId, ...events: readonly Aggregate.EventOf<typeof Day>[]) => Story.given(Day.ref(id), ...events);
const log = (id: DayId, mealId: string, eatenAt: number) => on(id, ...eaten({ id: mealId, eatenAt }));
const lentils = planOf({ title: 'Lentils', totalKcal: 500 });
const plan = (id: DayId, mealType: MealType = 'dinner') =>
  on(id, MealPlanned.make({ plan: { ...lentils, mealType } }));
const asked = EstimateAsked.make({
  readingId: 'r-1',
  mealId: 'm-9',
  aim: { _tag: 'NewMeal', evidence: { _tag: 'Words', text: 'rice', spoken: false } },
  eatenAt: noon,
  language: 'en',
});
const removed = MealRemoved.make({ mealId: 'm-1', photos: [], unread: [] });
const resized = MealItemResized.make({
  mealId: 'm-1',
  itemId: 'm-1.0',
  item: { ...rice, id: 'm-1.0', unscaled: null, portion: portion({ kcal: 360, quantity: 200 }) },
  said: saidOf(rice),
  choice: false,
});
const shelf = (...months: readonly string[]) => Story.view(Shelf, sam, { months });

describe('MonthBook', () => {
  it.effect('keeps each meal in one line, as its day shows it', () =>
    story(
      Story.given(
        day,
        ...eaten({
          id: 'm-1',
          eatenAt: noon,
          title: 'Rice bowl',
          source: 'photo',
          photos: ['sam/m-1/0.jpg'],
          foods: [rice, chicken, unsure],
        }),
      ),
      on(monday, HungerNoted.make({ level: 'hungry' }), FastNoted.make({ mealType: 'breakfast', fasted: true })),
      Story.view(MonthBook, december, {
        days: [
          {
            date: '2026-12-21',
            meals: [
              {
                id: 'm-1',
                title: 'Rice bowl',
                source: 'photo',
                photos: ['sam/m-1/0.jpg'],
                foods: ['Rice', 'Chicken', 'Sauce'],
                unsure: true,
                eatenAt: noon,
                mealType: 'lunch',
                totalKcal: 360,
                proteinG: 30,
                carbG: 60,
                fatG: 15,
                fiberG: 6,
              },
            ],
            hunger: 'hungry',
            fasted: ['breakfast'],
          },
        ],
      }),
      on(monday, resized),
      Story.view(MonthBook, december, ({ days }) => {
        expect(Arr.map(days, ({ meals }) => Arr.map(meals, ({ totalKcal }) => totalKcal))).toEqual([[540]]);
      }),
    ),
  );

  it.effect('lists its days and their meals latest first, whatever order they came in, and no other month', () =>
    story(
      asSam,
      log(tuesday, 'm-3', noon + DAY_MS),
      log(monday, 'm-1', noon),
      log(dayOf(sam, '2026-11-30'), 'm-0', noonOn('2026-11-30')),
      log(monday, 'm-2', noon + 60_000),
      Story.view(MonthBook, december, ({ days }) => {
        expect(Arr.map(days, ({ date, meals }) => [date, ...Arr.map(meals, ({ id }) => id)])).toEqual([
          ['2026-12-22', 'm-3'],
          ['2026-12-21', 'm-2', 'm-1'],
        ]);
      }),
    ),
  );

  it.effect('moves a meal from one month to another', () =>
    story(
      Story.given(day, ...eaten({ id: 'm-1', eatenAt: noon })),
      on(monday, MealMovedAway.make({ mealId: 'm-1', to: dayOf(sam, '2026-11-30'), unread: [] })),
      on(dayOf(sam, '2026-11-30'), ...eaten({ id: 'm-1', eatenAt: noonOn('2026-11-30'), mealType: 'dinner' })),
      Story.view(MonthBook, december, ({ days }) => {
        expect(Arr.map(days, ({ meals }) => meals.length)).toEqual([0]);
      }),
      Story.view(MonthBook, monthIdOf(sam, '2026-11'), ({ days }) => {
        expect(days).toMatchObject([{ date: '2026-11-30', meals: [{ id: 'm-1', mealType: 'dinner' }] }]);
      }),
    ),
  );

  it.effect('passes on nothing but the meals logged, since each event it passes on is kept with the whole month', () =>
    story(
      asSam,
      log(monday, 'm-1', noon),
      on(monday, HungerNoted.make({ level: 'ok' })),
      Story.emitted(MonthBook, december, (entries) => {
        expect(Arr.map(entries, ({ event }) => event._tag)).toEqual(['MealLogged']);
      }),
    ),
  );
});

describe('WeekPlan', () => {
  const week = weekIdOf(sam, '2026-12-23');
  const sunday = dayOf(sam, '2026-12-27');
  const shows = (...days: readonly (readonly [string, ...(readonly string[])])[]) =>
    Story.view(WeekPlan, week, (shown) => {
      expect(Arr.map(shown.days, ({ date, plans }) => [date, ...Arr.map(plans, ({ mealType }) => mealType)])).toEqual(
        days,
      );
    });

  it.effect('holds the plans of its seven days, in order, and of no other', () =>
    story(
      asSam,
      plan(sunday),
      plan(monday),
      plan(monday, 'lunch'),
      plan(dayOf(sam, '2026-12-20')),
      plan(dayOf(sam, '2026-12-28')),
      shows(['2026-12-21', 'dinner', 'lunch'], ['2026-12-27', 'dinner']),
      Story.view(WeekPlan, weekIdOf(sam, '2026-12-28'), ({ days }) => {
        expect(days).toEqual([{ date: '2026-12-28', plans: [{ ...lentils, mealType: 'dinner' }] }]);
      }),
    ),
  );

  it.effect('says which plans were eaten, takes them back, and lets a day with none go', () => {
    const doneAs = (doneMealId: string | null) =>
      Story.view(WeekPlan, week, ({ days }) => {
        expect(days).toMatchObject([{ plans: [{ doneMealId }] }]);
      });
    return story(
      asSam,
      plan(monday),
      on(monday, PlanEaten.make({ mealType: 'dinner', mealId: 'm-1' }), ...eaten({ id: 'm-1', eatenAt: noon })),
      doneAs('m-1'),
      on(monday, removed),
      doneAs(null),
      on(monday, PlanRemoved.make({ mealType: 'dinner' })),
      shows(),
    );
  });
});

describe('Shelf', () => {
  it.effect('holds each month once, latest first, whatever began a day in it', () =>
    story(
      asSam,
      log(dayOf(sam, '2026-07-01'), 'm-1', noonOn('2026-07-01')),
      on(dayOf(sam, '2026-12-01'), asked),
      plan(dayOf(sam, '2026-08-31')),
      on(dayOf(sam, '2025-10-02'), HungerNoted.make({ level: 'ok' })),
      on(dayOf(sam, '2026-09-02'), FastNoted.make({ mealType: 'lunch', fasted: true })),
      shelf('2026-12', '2026-09', '2026-08', '2026-07', '2025-10'),
      plan(dayOf(sam, '2026-07-30')),
      shelf('2026-12', '2026-09', '2026-08', '2026-07', '2025-10'),
    ),
  );
});

describe('a day', () => {
  it.effect('that is emptied leaves the history and stays in the book, where an erasure finds it', () =>
    story(
      asSam,
      log(monday, 'm-1', noon),
      on(monday, removed),
      Story.query(MealHistory, { words: null }, []),
      Story.view(Habits, sam, { meals: [] }),
      Story.view(MonthBook, december, { days: [{ date: '2026-12-21', meals: [], hunger: null, fasted: [] }] }),
      shelf('2026-12'),
    ),
  );

  it.effect('that is only being read is found too, and the foods it shows meanwhile change nothing', () =>
    story(
      asSam,
      on(monday, asked),
      on(monday, FoodSpotted.make({ readingId: 'r-1', food: rice })),
      Story.view(MonthBook, december, { days: [{ date: '2026-12-21', meals: [], hunger: null, fasted: [] }] }),
      shelf('2026-12'),
      Story.query(MealHistory, { words: null }, []),
    ),
  );

  it.effect('that is erased leaves every view, and the others stay', () =>
    story(
      asSam,
      log(monday, 'm-1', noon),
      plan(monday),
      on(monday, resized),
      log(tuesday, 'm-2', noon + DAY_MS),
      log(dayOf(sam, '2026-11-02'), 'm-0', noonOn('2026-11-02')),
      Story.rewrite(day, DeleteDay.make({})),
      Story.view(DaySheet, day, Story.none),
      Story.view(MonthBook, december, ({ days }) => {
        expect(Arr.map(days, ({ date }) => date)).toEqual(['2026-12-22']);
      }),
      Story.view(WeekPlan, weekIdOf(sam, '2026-12-21'), { days: [] }),
      Story.view(Habits, sam, ({ fixes, meals }) => {
        expect(fixes).toEqual([]);
        expect(Arr.map(meals, ({ id }) => id)).toEqual(['m-2', 'm-0']);
      }),
      Story.query(MealHistory, { words: null }, [{ date: '2026-12-22' }, { date: '2026-11-02' }]),
      Story.rewrite(Day.ref(tuesday), DeleteDay.make({})),
      Story.view(MonthBook, december, Story.none),
      shelf('2026-11'),
      Story.rewrite(Day.ref(dayOf(sam, '2026-11-02')), DeleteDay.make({})),
      Story.view(Shelf, sam, Story.none),
      Story.view(Habits, sam, Story.none),
      Story.query(MealHistory, { words: null }, []),
      // Written again after it was erased, by a phone that had not heard: it is found again.
      log(monday, 'm-1', noon),
      shelf('2026-12'),
      Story.view(MonthBook, december, ({ days }) => {
        expect(Arr.map(days, ({ date }) => date)).toEqual(['2026-12-21']);
      }),
    ),
  );
});

class JournalApi extends Domain.Api('JournalApi', {
  model: Journal,
  commands: ['LogMeal', 'EditMeal'],
  views: ['MonthBook', 'WeekPlan', 'Shelf', 'Habits'],
  queries: ['MealHistory'],
}) {}

const signedIn = (personId: PersonId) =>
  JournalApi.clientInProcess.pipe(
    Effect.provideService(Session, Effect.provideService(CurrentPerson, { personId })),
    Effect.provideService(Throttle, (effect) => effect),
  );

describe('the journal, through an Api', () => {
  const lunch = LogMeal.make({
    day: monday,
    mealId: 'm-1',
    eatenAt: noon,
    mealType: 'lunch',
    source: 'manual',
    title: 'Rice',
    spread: 0,
    photos: [],
    items: [food({ name: 'Rice', kcal: 180, portion: portion({ kcal: 180 }) })],
  });
  const week = weekIdOf(sam, '2026-12-21');

  it.live('answers its owner with what they just wrote, and nobody else', () =>
    Effect.gen(function* () {
      const asOwner = yield* signedIn(sam);
      const { stream, version } = yield* asOwner.LogMeal(lunch);
      const written = { atLeast: { stream, version } };
      const seen = yield* Effect.all(
        [
          asOwner.MonthBook.get(december, written),
          asOwner.Shelf.get(sam, written),
          asOwner.Habits.get(sam, written),
          asOwner.WeekPlan.get(week, written),
          asOwner.MealHistory({ words: null }, written),
        ],
        { concurrency: 1 },
      );
      expect(seen).toMatchObject([
        { days: [{ meals: [{ id: 'm-1' }] }] },
        { months: ['2026-12'] },
        { meals: [{ id: 'm-1' }] },
        { days: [] },
        { entries: [{ meals: [{ id: 'm-1' }] }], cursor: null },
      ]);

      const asOther = yield* signedIn(alex);
      const refusals = yield* Effect.all(
        [
          asOther.MonthBook.get(december).pipe(Effect.flip),
          asOther.Shelf.get(sam).pipe(Effect.flip),
          asOther.Habits.get(sam).pipe(Effect.flip),
          asOther.WeekPlan.get(week).pipe(Effect.flip),
          // Their own, but no month or week that exists.
          asOwner.MonthBook.get(MonthId.make('sam.2026-13')).pipe(Effect.flip),
          asOwner.WeekPlan.get(WeekId.make('sam.2026-12-22')).pipe(Effect.flip),
        ],
        { concurrency: 1 },
      );
      expect(refusals).toEqual(Arr.replicate(NotYours.make(), 6));
      const history = yield* asOther.MealHistory({ words: null });
      expect(history).toEqual({ entries: [], cursor: null });
    }).pipe(Effect.scoped, Effect.provide(Journal.layer(handlers).pipe(Layer.provide(Domain.InMemory)))),
  );

  it.live('searches a name that was just given, when the history is the first thing read', () =>
    Effect.gen(function* () {
      const asOwner = yield* signedIn(sam);
      yield* asOwner.LogMeal(lunch);
      // The shelf hears nothing of a new name: only the month can say it is not there yet.
      const { stream, version } = yield* asOwner.EditMeal({ day: monday, mealId: 'm-1', title: 'Risotto' });
      const { entries } = yield* asOwner.MealHistory({ words: 'risotto' }, { atLeast: { stream, version } });
      expect(entries).toMatchObject([{ meals: [{ id: 'm-1', title: 'Risotto' }] }]);
    }).pipe(Effect.scoped, Effect.provide(Journal.layer(handlers).pipe(Layer.provide(Domain.InMemory)))),
  );

  it.live('tells a screen that watches a view which passes nothing on', () =>
    Effect.gen(function* () {
      const asOwner = yield* signedIn(sam);
      yield* asOwner.LogMeal(lunch);
      const second = { ...lunch, mealId: 'm-2', eatenAt: noon + 60_000 };
      const seen = yield* asOwner.Habits.watch(sam).pipe(
        Stream.tap(({ state }) => (state?.meals.length === 1 ? asOwner.LogMeal(second) : Effect.void)),
        Stream.takeUntil(({ state }) => state?.meals.length === 2),
        Stream.runLast,
      );
      expect(seen).toMatchObject({ _tag: 'Some', value: { state: { meals: [{ id: 'm-2' }, { id: 'm-1' }] } } });
    }).pipe(Effect.scoped, Effect.provide(Journal.layer(handlers).pipe(Layer.provide(Domain.InMemory)))),
  );
});

describe('what the journal keeps', () => {
  it.effect('no event with the plans, the months and the habits, which would hold all of them each time', () =>
    story(
      asSam,
      log(monday, 'm-1', noon),
      plan(monday),
      Story.emitted(WeekPlan, weekIdOf(sam, '2026-12-21'), []),
      Story.emitted(Shelf, sam, []),
      Story.emitted(Habits, sam, []),
    ),
  );

  it.live('nothing of the foods a day shows while it is read, in its month or its week', () =>
    Effect.gen(function* () {
      const days = yield* Day;
      const asOwner = yield* signedIn(sam);
      const at = DateTime.makeUnsafe(noon);
      const begun = yield* days.import(
        monday,
        [
          { event: asked, at },
          { event: ReadingRestarted.make({ readingId: 'r-1', attempt: 1 }), at },
        ],
        { commandId: 'import:monday' },
      );
      const last = Effect.fnUntraced(function* ({ stream, version }: typeof begun) {
        const written = { atLeast: { stream, version } };
        const month = yield* asOwner.MonthBook.snapshot(december, written);
        const week = yield* asOwner.WeekPlan.snapshot(weekIdOf(sam, '2026-12-21'), written);
        return [month.position, week.position];
      });
      const before = yield* last(begun);
      const spotted = yield* days.send(SpotFood.make({ day: monday, readingId: 'r-1', attempt: 1, food: rice }));
      const after = yield* last(spotted);
      expect(before).not.toContain(null);
      expect(spotted.version).toBe(begun.version + 1);
      expect(after).toEqual(before);
    }).pipe(Effect.scoped, Effect.provide(Journal.layer(handlers).pipe(Layer.provide(Domain.InMemory)))),
  );
});

describe('ids of the journal', () => {
  it('name a month or a week that exists, of one person', () => {
    expect(Arr.map(['sam.2026-12', 'sam.2026-13', 'sam.2026-1', 'sam.2026-12-01', 'sam', '.2026-12'], isMonthId)).toEqual(
      [true, false, false, false, false, false],
    );
    expect(Arr.map(['sam.2026-12-21', 'sam.2026-12-22', 'sam.2026-12', '.2026-12-21'], isWeekId)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(weekIdOf(sam, '2026-12-27')).toBe('sam.2026-12-21');
    expect(weekIdOf(sam, '2027-01-01')).toBe('sam.2026-12-28');
  });
});
