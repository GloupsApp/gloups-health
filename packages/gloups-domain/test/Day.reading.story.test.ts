import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';

import { Account } from '../src/Account/Account.aggregate.ts';
import { QuotaExhausted } from '../src/Account/QuotaExhausted.rejection.ts';
import { PlanStarted } from '../src/Account/RecordStoreEvent.command.ts';
import { AnalysisReserved } from '../src/Account/ReserveAnalysis.command.ts';
import { AnalysisReturned, ReturnAllowance } from '../src/Account/ReturnAllowance.command.ts';
import { FoodsAdded } from '../src/Day/AddFoods.command.ts';
import { AskEstimate, EstimateAsked } from '../src/Day/AskEstimate.command.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { DaySheet } from '../src/Day/DaySheet.view.ts';
import { DismissReading, ReadingDismissed } from '../src/Day/DismissReading.command.ts';
import { ExpireEstimate } from '../src/Day/ExpireEstimate.command.ts';
import { EatPlanned, PlanEaten } from '../src/Day/EatPlanned.command.ts';
import { EstimateFailed, FailEstimate } from '../src/Day/FailEstimate.command.ts';
import { LogMeal, MealLogged } from '../src/Day/LogMeal.command.ts';
import { newMeal, plateOf } from '../src/Day/Meal.ts';
import { MealNotFound } from '../src/Day/MealNotFound.rejection.ts';
import { MealMovedAway, MoveMeal } from '../src/Day/MoveMeal.command.ts';
import { MealPlanned } from '../src/Day/PlanMeal.command.ts';
import { type Aim, runOf } from '../src/Day/Reading.ts';
import { MealCorrected, RecordEstimate } from '../src/Day/RecordEstimate.command.ts';
import { MealRemoved, RemoveMeal } from '../src/Day/RemoveMeal.command.ts';
import { ReadingRestarted, RestartReading } from '../src/Day/RestartReading.command.ts';
import { FoodSpotted, SpotFood } from '../src/Day/SpotFood.command.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import type { Food } from '../src/rules/meal.ts';
import { dishOf, foodFromPlan, planOf } from '../src/rules/planned.ts';
import {
  asAlex,
  asSam,
  chicken,
  day,
  food,
  logged,
  lunchLogged,
  monday,
  noon,
  rice,
  sam,
  story,
  tuesday,
} from './Day.fixtures.ts';

const account = Account.ref(sam);
const words = { _tag: 'NewMeal', evidence: { _tag: 'Words', text: 'a bowl of rice', spoken: true } } as const;
const photo = {
  _tag: 'NewMeal',
  evidence: { _tag: 'Photo', key: 'sam/m-1/0.jpg', note: 'no sauce', depth: { distanceCm: 40, frameWidthCm: 30 } },
} as const;
const more = { _tag: 'MoreFoods', text: 'and a flan' } as const;
const correction = { _tag: 'Correction', text: 'it was a bigger plate' } as const;

const asking = { day: monday, eatenAt: noon, language: 'en' } as const;
const ask = (readingId: string, aim: Aim, mealId = 'm-1') => AskEstimate.make({ ...asking, readingId, mealId, aim });
const asked = (readingId: string, aim: Aim, mealId = 'm-1') =>
  EstimateAsked.make({ readingId, mealId, aim, eatenAt: noon, language: 'en' });
const reserved = (readingId: string, on = '2026-12-21') =>
  AnalysisReserved.make({ runId: runOf({ day: monday, readingId }), on });
const running = { day: monday, readingId: 'r-1', attempt: 1 } as const;
const begun = (readingId = 'r-1') => ReadingRestarted.make({ readingId, attempt: 1 });

const answer = {
  ...running,
  title: 'A plate of rice',
  mealType: 'breakfast',
  eatenAt: noon - 3_600_000,
  spread: 0.2,
  scale: 'a fork',
  model: 'the-model',
  items: [rice],
  corrects: null,
} as const;

const anyLogged = MealLogged.make({
  meal: newMeal({
    id: 'm-1',
    eatenAt: answer.eatenAt,
    mealType: 'breakfast',
    source: 'voice',
    title: answer.title,
    model: 'the-model',
    spread: 0.2,
    scale: 'a fork',
    photos: [],
    foods: [rice],
  }),
});

const noonClock = Story.clock('2026-12-21T12:05:00Z');

describe('AskEstimate', () => {
  it.effect('sets an analysis aside with the reading, three a day on the free plan', () =>
    story(
      noonClock,
      asSam,
      Story.when(ask('r-1', words)),
      Story.then(day, asked('r-1', words)),
      Story.then(account, reserved('r-1')),
      Story.when(ask('r-2', words, 'm-2')),
      Story.then(day, asked('r-2', words, 'm-2')),
      Story.then(account, reserved('r-2')),
      Story.when(ask('r-3', words, 'm-3')),
      Story.then(day, asked('r-3', words, 'm-3')),
      Story.then(account, reserved('r-3')),
      Story.when(ask('r-4', words, 'm-4')),
      Story.rejected(QuotaExhausted.make({ resetsAt: Date.UTC(2026, 11, 22) })),
      Story.then(day),
      Story.clock('2026-12-22T00:00:00Z'),
      Story.when(ask('r-4', words, 'm-4')),
      Story.then(day, asked('r-4', words, 'm-4')),
      Story.then(account, reserved('r-4', '2026-12-22')),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.reading).toHaveLength(4);
        expect(sheet.reading[0]).toEqual({
          id: 'r-1',
          mealId: 'm-1',
          aim: words,
          eatenAt: noon,
          attempt: 0,
          foods: [],
          failed: null,
        });
      }),
    ),
  );

  it.effect('counts nothing on a paid plan', () =>
    story(
      noonClock,
      asSam,
      Story.given(account, PlanStarted.make({ product: 'yearly', paidUntil: null, saidAt: noon })),
      Story.when(ask('r-1', photo)),
      Story.then(day, asked('r-1', photo)),
      Story.then(account),
    ),
  );

  it.effect('asks for one meal once, whatever the reading is called', () =>
    story(
      noonClock,
      asSam,
      Story.given(day, asked('r-1', photo)),
      Story.when(ask('r-1', photo)),
      Story.then(day),
      Story.when(ask('r-2', photo)),
      Story.then(day),
      Story.given(Day.ref(tuesday), lunchLogged),
      Story.when(AskEstimate.make({ ...asking, day: tuesday, readingId: 'r-3', mealId: 'm-1', aim: words })),
      Story.then(Day.ref(tuesday)),
      Story.then(account),
    ),
  );

  it.effect('asks for foods on a meal that is there, and for its correction', () =>
    story(
      noonClock,
      asSam,
      Story.given(day, lunchLogged),
      Story.when(ask('r-1', more)),
      Story.then(day, asked('r-1', more)),
      Story.then(account, reserved('r-1')),
      Story.when(ask('r-2', correction)),
      Story.then(day, asked('r-2', correction)),
      Story.then(account, reserved('r-2')),
      Story.when(ask('r-3', more, 'gone')),
      Story.rejected(MealNotFound.make()),
      Story.then(account),
      // Two sentences on one meal are read side by side.
      Story.when(ask('r-3', { ...more, text: 'and tea' })),
      Story.then(day, asked('r-3', { ...more, text: 'and tea' })),
      Story.then(account, reserved('r-3')),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.reading).toMatchObject([{ id: 'r-1' }, { id: 'r-2' }, { id: 'r-3' }]);
      }),
    ),
  );

  it.effect('pays for each reading, whatever a client calls it: a name serves one meal, once', () =>
    story(
      noonClock,
      asSam,
      Story.when(ask('r-1', words)),
      Story.then(day, asked('r-1', words)),
      Story.then(account, reserved('r-1')),
      Story.when(RestartReading.make(running)),
      Story.then(day, begun()),
      Story.when(RecordEstimate.make(answer)),
      Story.then(day, anyLogged),
      // It has left the day, and its name with it. The account remembers.
      Story.when(ask('r-1', words, 'm-2')),
      Story.then(day),
      Story.when(ask('r-1', correction)),
      Story.then(day),
      Story.then(account),
      // Of another day it is another run, which costs its own analysis.
      Story.when(AskEstimate.make({ ...asking, day: tuesday, readingId: 'r-1', mealId: 'm-1', aim: words })),
      Story.then(Day.ref(tuesday), asked('r-1', words)),
      Story.then(account, AnalysisReserved.make({ runId: runOf({ day: tuesday, readingId: 'r-1' }), on: '2026-12-21' })),
      // And a cancel there gives back that one alone.
      Story.when(ReturnAllowance.make({ person: sam, runId: runOf({ day: tuesday, readingId: 'r-1' }), wasted: false })),
      Story.then(account, AnalysisReturned.make({ runId: runOf({ day: tuesday, readingId: 'r-1' }), wasted: false })),
      Story.state(account, { analyses: { on: '2026-12-21', ids: [runOf({ day: monday, readingId: 'r-1' })], wasted: 0 } }),
    ),
  );

  it.effect('asks nothing for free once a day has gone by and its count with it', () =>
    story(
      Story.clock('2026-12-22T09:00:00Z'),
      asSam,
      Story.given(account, reserved('r-1'), reserved('r-9', '2026-12-22')),
      Story.given(day, lunchLogged),
      Story.when(ask('r-1', correction)),
      Story.then(day, asked('r-1', correction)),
      Story.then(account, reserved('r-1', '2026-12-22')),
    ),
  );

  it.effect("refuses someone else's day, and a photo that is not this meal's", () =>
    story(
      noonClock,
      asAlex,
      Story.when(ask('r-1', words)),
      Story.rejected(NotYours.make()),
      asSam,
      Story.when(ask('r-1', { ...photo, evidence: { ...photo.evidence, key: 'alex/m-1/0.jpg' } })),
      Story.rejected(NotYours.make()),
      Story.when(ask('r-1', { ...photo, evidence: { ...photo.evidence, key: 'sam/m-2/0.jpg' } })),
      Story.rejected(NotYours.make()),
    ),
  );
});

describe('a reading', () => {
  it.effect('shows its foods as they come, and starts over when the model does', () =>
    story(
      Story.given(day, asked('r-1', photo)),
      // Nobody writes before a run begins.
      Story.when(SpotFood.make({ ...running, food: rice })),
      Story.then(day),
      Story.when(RestartReading.make(running)),
      Story.then(day, begun()),
      Story.when(RestartReading.make(running)),
      Story.then(day),
      Story.when(SpotFood.make({ ...running, food: rice })),
      Story.then(day, FoodSpotted.make({ readingId: 'r-1', food: rice })),
      Story.when(SpotFood.make({ ...running, food: chicken })),
      Story.then(day, FoodSpotted.make({ readingId: 'r-1', food: chicken })),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.reading).toMatchObject([{ foods: [{ name: 'Rice' }, { name: 'Chicken' }] }]);
      }),
      Story.when(RestartReading.make(running)),
      Story.then(day, begun()),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.reading).toMatchObject([{ attempt: 1, foods: [] }]);
      }),
    ),
  );

  it.effect('listens to its last run alone', () =>
    story(
      Story.given(day, asked('r-1', photo), begun(), FoodSpotted.make({ readingId: 'r-1', food: rice })),
      Story.when(RestartReading.make({ ...running, attempt: 2 })),
      Story.then(day, ReadingRestarted.make({ readingId: 'r-1', attempt: 2 })),
      Story.when(RestartReading.make(running)),
      Story.then(day),
      Story.when(SpotFood.make({ ...running, food: rice })),
      Story.then(day),
      Story.when(RecordEstimate.make(answer)),
      Story.then(day),
      Story.when(FailEstimate.make({ ...running, reason: 'unreadable' })),
      Story.then(day),
      Story.state(day, (state) => {
        expect(state.reading).toMatchObject([{ attempt: 2, foods: [], failed: null }]);
      }),
    ),
  );

  it.effect('becomes a meal, with its photo and at the hour it belongs to, once', () =>
    story(
      Story.given(day, asked('r-1', photo), begun()),
      Story.when(RecordEstimate.make(answer)),
      Story.then(
        day,
        MealLogged.make({
          meal: newMeal({
            id: 'm-1',
            eatenAt: noon - 3_600_000,
            mealType: 'breakfast',
            source: 'photo',
            title: 'A plate of rice',
            model: 'the-model',
            spread: 0.2,
            scale: 'a fork',
            photos: ['sam/m-1/0.jpg'],
            foods: [rice],
          }),
        }),
      ),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.reading).toEqual([]);
        expect(sheet.meals).toHaveLength(1);
      }),
      Story.when(RecordEstimate.make(answer)),
      Story.then(day),
      Story.when(ExpireEstimate.make({ day: monday, readingId: 'r-1' })),
      Story.then(day),
    ),
  );

  it.effect('says a meal was spoken when it was', () =>
    story(
      Story.given(day, asked('r-1', words), begun()),
      Story.when(RecordEstimate.make({ ...answer, scale: null })),
      Story.then(
        day,
        MealLogged.make({
          meal: newMeal({
            id: 'm-1',
            eatenAt: answer.eatenAt,
            mealType: 'breakfast',
            source: 'voice',
            title: answer.title,
            model: 'the-model',
            spread: 0.2,
            scale: null,
            photos: [],
            foods: [rice],
          }),
        }),
      ),
    ),
  );

  it.effect('adds its foods to the meal it was asked for', () =>
    story(
      Story.given(day, lunchLogged, asked('r-1', more), begun()),
      Story.when(RecordEstimate.make({ ...answer, items: [food({ name: 'Flan', kcal: 200 })] })),
      Story.then(
        day,
        FoodsAdded.make({
          mealId: 'm-1',
          readingId: 'r-1',
          items: [{ ...food({ name: 'Flan', kcal: 200 }), id: 'm-1.2', unscaled: null }],
          nextLine: 3,
        }),
      ),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.reading).toEqual([]);
        expect(sheet.meals).toMatchObject([{ title: 'Rice and chicken', mealType: 'lunch', nextLine: 3 }]);
      }),
    ),
  );

  const plate = plateOf(lunchLogged.meal);
  it.effect.each([
    { what: 'a food taken off', read: { ...plate, items: Arr.take(plate.items, 1) } },
    { what: 'a food put right', read: { ...plate, items: Arr.map(plate.items, (line) => ({ ...line, confidence: 1 })) } },
    { what: 'another name', read: { ...plate, title: 'Leftovers' } },
    { what: 'another moment', read: { ...plate, mealType: 'snack' as const } },
  ])('leaves a meal as it is when the model read $what', ({ read }) =>
    story(
      Story.given(day, lunchLogged, asked('r-1', correction), begun()),
      Story.when(RecordEstimate.make({ ...answer, corrects: read })),
      Story.then(day, EstimateFailed.make({ readingId: 'r-1', reason: 'changed' })),
    ),
  );

  it.effect('writes the meal anew from what was said of it, under new names', () =>
    story(
      Story.given(day, lunchLogged, asked('r-1', correction), begun()),
      Story.when(RecordEstimate.make({
        ...answer,
        items: [food({ name: 'Rice', kcal: 360 })],
        corrects: plateOf(lunchLogged.meal),
      })),
      Story.then(
        day,
        MealCorrected.make({
          mealId: 'm-1',
          readingId: 'r-1',
          words: 'it was a bigger plate',
          title: 'A plate of rice',
          mealType: 'breakfast',
          spread: 0.2,
          items: [{ ...food({ name: 'Rice', kcal: 360 }), id: 'm-1.2', unscaled: null }],
          nextLine: 3,
        }),
      ),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.reading).toEqual([]);
        // The hour, the photo and what it was measured against stay.
        expect(sheet.meals).toMatchObject([
          { eatenAt: noon, photos: ['sam/m-1/0.jpg'], scale: 'a 26 cm plate', model: 'a-model', nextLine: 3 },
        ]);
      }),
    ),
  );

  it.effect('stays on the day when it fails, until it is asked again', () =>
    story(
      noonClock,
      asSam,
      Story.given(day, asked('r-1', photo), begun()),
      Story.when(FailEstimate.make({ ...running, reason: 'no_food' })),
      Story.then(day, EstimateFailed.make({ readingId: 'r-1', reason: 'no_food' })),
      Story.when(SpotFood.make({ ...running, food: rice })),
      Story.then(day),
      Story.when(RestartReading.make({ ...running, attempt: 2 })),
      Story.then(day),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.reading).toMatchObject([{ id: 'r-1', failed: 'no_food' }]);
      }),
      Story.when(ask('r-2', photo)),
      Story.then(day, asked('r-2', photo)),
      Story.then(account, reserved('r-2')),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.reading).toMatchObject([{ id: 'r-2', failed: null }]);
      }),
    ),
  );

  it.effect('gives its photo up when the same meal is told in words instead', () =>
    story(
      noonClock,
      asSam,
      Story.given(day, asked('r-1', photo), EstimateFailed.make({ readingId: 'r-1', reason: 'unreadable' })),
      Story.when(ask('r-2', words)),
      Story.then(
        day,
        MealRemoved.make({ mealId: 'm-1', photos: ['sam/m-1/0.jpg'], unread: [] }),
        asked('r-2', words),
      ),
      Story.then(account, reserved('r-2')),
    ),
  );

  it.effect('leaves its photo to the meal written by hand in its place', () =>
    story(
      asSam,
      Story.given(day, asked('r-1', photo), EstimateFailed.make({ readingId: 'r-1', reason: 'unreadable' })),
      Story.when(
        LogMeal.make({
          day: monday,
          mealId: 'm-1',
          eatenAt: noon,
          mealType: 'lunch',
          source: 'manual',
          title: 'Rice',
          spread: 0,
          photos: [],
          items: [rice],
        }),
      ),
      Story.then(
        day,
        MealLogged.make({
          meal: newMeal({
            id: 'm-1',
            eatenAt: noon,
            mealType: 'lunch',
            source: 'manual',
            title: 'Rice',
            model: null,
            spread: 0,
            scale: null,
            photos: ['sam/m-1/0.jpg'],
            foods: [rice],
          }),
        }),
      ),
      Story.view(DaySheet, day, { reading: [] }),
    ),
  );

  it.effect('closes at its deadline, whichever run it is at', () =>
    story(
      Story.given(day, asked('r-1', words), begun()),
      Story.when(ExpireEstimate.make({ day: monday, readingId: 'r-1' })),
      Story.then(day, EstimateFailed.make({ readingId: 'r-1', reason: 'unavailable' })),
      Story.when(ExpireEstimate.make({ day: monday, readingId: 'r-1' })),
      Story.then(day),
    ),
  );
});

describe('a reading nobody wants any more', () => {
  const ofPhoto = { day: monday, mealId: 'm-1', eatenAt: noon, mealType: 'lunch' } as const;
  const kept = (title: string, foods: readonly Food[]) =>
    MealLogged.make({
      meal: newMeal({
        id: 'm-1',
        eatenAt: noon,
        mealType: 'lunch',
        source: 'manual',
        title,
        model: null,
        spread: 0,
        scale: null,
        photos: ['sam/m-1/0.jpg'],
        foods,
      }),
    });

  it.effect('says it is over when its meal is written by hand first, and leaves it the photo', () =>
    story(
      asSam,
      Story.given(day, asked('r-1', photo), begun()),
      Story.when(LogMeal.make({ ...ofPhoto, source: 'manual', title: 'Rice', spread: 0, photos: [], items: [rice] })),
      Story.then(day, ReadingDismissed.make({ readingId: 'r-1', unread: true }), kept('Rice', [rice])),
      Story.view(DaySheet, day, { reading: [] }),
    ),
  );

  it.effect('gives nothing back for it once a food was shown', () =>
    story(
      asSam,
      Story.given(day, asked('r-1', photo), begun(), FoodSpotted.make({ readingId: 'r-1', food: chicken })),
      Story.when(LogMeal.make({ ...ofPhoto, source: 'manual', title: 'Rice', spread: 0, photos: [], items: [rice] })),
      Story.then(day, ReadingDismissed.make({ readingId: 'r-1', unread: false }), kept('Rice', [rice])),
    ),
  );

  it.effect('says so too when a plan is eaten, or a meal comes from another day, in its place', () => {
    const { doneMealId: _made, ...lentils } = planOf({ title: 'Lentils', totalKcal: 500 });
    const plan = MealPlanned.make({ plan: { ...lentils, mealType: 'lunch', doneMealId: null } });
    const over = ReadingDismissed.make({ readingId: 'r-1', unread: true });
    return story(
      asSam,
      Story.given(Day.ref(tuesday), plan, MealLogged.make({ meal: { ...lunchLogged.meal, id: 'm-2', photos: [] } })),
      Story.given(day, asked('r-1', photo), asked('r-2', { ...photo, evidence: { ...photo.evidence, key: 'sam/m-2/0.jpg' } }, 'm-2')),
      Story.when(EatPlanned.make({ from: tuesday, to: monday, mealType: 'lunch', dish: dishOf(plan.plan), mealId: 'm-1', eatenAt: noon })),
      Story.then(Day.ref(tuesday), PlanEaten.make({ mealType: 'lunch', mealId: 'm-1' })),
      Story.then(day, over, kept('Lentils', [foodFromPlan(planOf(lentils))])),
      Story.when(MoveMeal.make({ from: tuesday, to: monday, mealId: 'm-2', eatenAt: noon, mealType: 'lunch' })),
      Story.then(Day.ref(tuesday), MealMovedAway.make({ mealId: 'm-2', to: monday, unread: [] })),
      Story.then(
        day,
        ReadingDismissed.make({ readingId: 'r-2', unread: true }),
        MealLogged.make({ meal: { ...lunchLogged.meal, id: 'm-2', photos: ['sam/m-2/0.jpg'] } }),
      ),
    );
  });

  it.effect('ends once when its meal is moved within its own day', () =>
    story(
      asSam,
      Story.given(day, lunchLogged, asked('r-1', correction)),
      Story.when(MoveMeal.make({ from: monday, to: monday, mealId: 'm-1', eatenAt: noon, mealType: 'lunch' })),
      Story.then(day, MealMovedAway.make({ mealId: 'm-1', to: monday, unread: ['r-1'] }), lunchLogged),
    ),
  );

  it.effect('goes with the meal it would have been, its photo too, and an answer that comes late is ignored', () =>
    story(
      asSam,
      Story.given(day, asked('r-1', photo), begun()),
      Story.when(RemoveMeal.make({ day: monday, mealId: 'm-1' })),
      Story.then(day, MealRemoved.make({ mealId: 'm-1', photos: ['sam/m-1/0.jpg'], unread: ['r-1'] })),
      Story.when(RecordEstimate.make(answer)),
      Story.then(day),
      Story.view(DaySheet, day, { meals: [], reading: [] }),
    ),
  );

  it.effect('gives nothing back once a food was shown, or once it failed', () =>
    story(
      asSam,
      Story.given(
        day,
        logged(rice),
        asked('r-1', more),
        begun(),
        FoodSpotted.make({ readingId: 'r-1', food: chicken }),
        asked('r-2', correction),
        EstimateFailed.make({ readingId: 'r-2', reason: 'unavailable' }),
        asked('r-3', { ...more, text: 'and tea' }),
      ),
      Story.when(RemoveMeal.make({ day: monday, mealId: 'm-1' })),
      Story.then(day, MealRemoved.make({ mealId: 'm-1', photos: ['sam/m-1/0.jpg'], unread: ['r-3'] })),
    ),
  );

  it.effect('stops when its meal leaves for another day', () =>
    story(
      asSam,
      Story.given(day, lunchLogged, asked('r-1', correction)),
      Story.when(MoveMeal.make({ from: monday, to: tuesday, mealId: 'm-1', eatenAt: noon, mealType: 'lunch' })),
      Story.then(day, MealMovedAway.make({ mealId: 'm-1', to: tuesday, unread: ['r-1'] })),
      Story.then(Day.ref(tuesday), lunchLogged),
      Story.view(DaySheet, day, { reading: [] }),
    ),
  );

  it.effect('can be dismissed, and leaves the meal it was for', () =>
    story(
      asSam,
      Story.given(
        day,
        lunchLogged,
        asked('r-1', correction),
        EstimateFailed.make({ readingId: 'r-1', reason: 'unreadable' }),
        asked('r-2', more),
      ),
      Story.when(DismissReading.make({ day: monday, readingId: 'r-1' })),
      Story.then(day, ReadingDismissed.make({ readingId: 'r-1', unread: false })),
      Story.when(DismissReading.make({ day: monday, readingId: 'r-2' })),
      Story.then(day, ReadingDismissed.make({ readingId: 'r-2', unread: true })),
      Story.when(DismissReading.make({ day: monday, readingId: 'r-2' })),
      Story.then(day),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.reading).toEqual([]);
        expect(sheet.meals).toHaveLength(1);
      }),
      asAlex,
      Story.when(DismissReading.make({ day: monday, readingId: 'r-1' })),
      Story.rejected(NotYours.make()),
    ),
  );

  it.effect('takes its photo along when the meal was never read', () =>
    story(
      asSam,
      Story.given(day, asked('r-1', photo), EstimateFailed.make({ readingId: 'r-1', reason: 'no_food' })),
      Story.when(DismissReading.make({ day: monday, readingId: 'r-1' })),
      Story.then(day, MealRemoved.make({ mealId: 'm-1', photos: ['sam/m-1/0.jpg'], unread: [] })),
      Story.view(DaySheet, day, { reading: [] }),
    ),
  );
});
