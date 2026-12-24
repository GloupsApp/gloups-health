import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Stream from 'effect/Stream';

import { Account } from '../src/Account/Account.aggregate.ts';
import { PlanStarted } from '../src/Account/RecordStoreEvent.command.ts';
import { QuotaExhausted } from '../src/Account/QuotaExhausted.rejection.ts';
import { AnalysisReserved } from '../src/Account/ReserveAnalysis.command.ts';
import { AnalysisReturned } from '../src/Account/ReturnAllowance.command.ts';
import { type AiCode, AiFailure } from '../src/Ai/Failure.ts';
import type { MealReader } from '../src/Ai/MealReader.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { ProfileSaved } from '../src/Body/SaveProfile.command.ts';
import { AddFoods, FoodsAdded } from '../src/Day/AddFoods.command.ts';
import { AskEstimate, EstimateAsked } from '../src/Day/AskEstimate.command.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { DaySheet } from '../src/Day/DaySheet.view.ts';
import { DismissReading, ReadingDismissed } from '../src/Day/DismissReading.command.ts';
import { EstimateFailed } from '../src/Day/FailEstimate.command.ts';
import { LogMeal, MealLogged } from '../src/Day/LogMeal.command.ts';
import { newMeal, saidOf } from '../src/Day/Meal.ts';
import { MealMovedAway, MoveMeal } from '../src/Day/MoveMeal.command.ts';
import { type Aim, runOf } from '../src/Day/Reading.ts';
import { MealCorrected } from '../src/Day/RecordEstimate.command.ts';
import { MealRemoved, RemoveMeal } from '../src/Day/RemoveMeal.command.ts';
import { MealItemRemoved, RemoveMealItem } from '../src/Day/RemoveMealItem.command.ts';
import { ReadingRestarted } from '../src/Day/RestartReading.command.ts';
import { FoodSpotted } from '../src/Day/SpotFood.command.ts';
import { PhotoStore } from '../src/PhotoStore.external.ts';
import { ReadingPlateLive } from '../src/Reading/ReadingPlate.policy.ts';
import { DAY_MS } from '../src/rules/calendar.ts';
import type { Food, MealType } from '../src/rules/meal.ts';
import { toEstimation } from '../src/rules/meal.ts';
import { asSam, chicken, day, food, logged, lunchLogged, monday, noon, portion, rice, sam, tuesday } from './Day.fixtures.ts';
import { besides, chickenItem, done, estimated, part, Plates, restarted, riceItem, says, scripted } from './Reading.fixtures.ts';

const account = Account.ref(sam);
const plate = new Uint8Array([1, 2, 3]);

/** A model that answers from a script, and a store whose photos arrive when the story says so. */
function reading(script: Partial<MealReader['Service']>) {
  const reader = scripted(script);
  const layer = Layer.merge(besides, ReadingPlateLive.pipe(Layer.provide(reader.layer)));
  return { ...reader, story: Story.make(Plates, { layer, stub: [PhotoStore] }) };
}

/** The photo of this meal is asked for, and is there. */
const photoArrives = (mealId = 'm-1') =>
  [
    Story.call(PhotoStore.read, { key: `sam/${mealId}/0.jpg` }),
    Story.succeed(PhotoStore.read, plate),
  ] as const;

const photoOf = (mealId: string, said: { readonly note?: string } = {}) =>
  ({
    _tag: 'NewMeal',
    evidence: { _tag: 'Photo', key: `sam/${mealId}/0.jpg`, note: said.note ?? null, depth: null },
  }) as const;
const words = { _tag: 'NewMeal', evidence: { _tag: 'Words', text: 'rice and chicken', spoken: false } } as const;
const more = { _tag: 'MoreFoods', text: 'and a flan' } as const;
const correction = { _tag: 'Correction', text: 'it was a bigger plate' } as const;

interface Asked {
  readonly aim: Aim;
  readonly readingId?: string;
  readonly mealId?: string;
  readonly eatenAt?: number;
}
const asking = ({ aim, eatenAt = noon, mealId = 'm-1', readingId = 'r-1' }: Asked) =>
  ({ readingId, mealId, aim, eatenAt, language: 'en' }) as const;
const ask = (asked: Asked) => Story.when(AskEstimate.make({ day: monday, ...asking(asked) }));
const asked = (said: Asked) => EstimateAsked.make(asking(said));

const runId = (readingId = 'r-1') => runOf({ day: monday, readingId });
const reserved = (readingId?: string) => AnalysisReserved.make({ runId: runId(readingId), on: '2026-12-21' });
const returned = (readingId?: string, wasted = false) => AnalysisReturned.make({ runId: runId(readingId), wasted });
/** The model was paid for it, or may have been. */
const wasted = (readingId?: string) => returned(readingId, true);
const begun = (readingId = 'r-1') => ReadingRestarted.make({ readingId, attempt: 1 });
const spotted = (one: Food, readingId = 'r-1') => FoodSpotted.make({ readingId, food: one });
const failed = (reason: EstimateFailed['reason'], readingId = 'r-1') => EstimateFailed.make({ readingId, reason });

/** The meal the model answers with, unless told otherwise. */
const landed = (said: { readonly id?: string; readonly eatenAt?: number; readonly mealType?: MealType; readonly photo?: boolean }) => {
  const { eatenAt = noon, id = 'm-1', mealType = 'lunch', photo = false } = said;
  return MealLogged.make({
    meal: newMeal({
      id,
      eatenAt,
      mealType,
      source: photo ? 'photo' : 'text',
      title: 'Rice and chicken',
      model: 'the-model',
      spread: 0.2,
      scale: photo ? 'a 26 cm plate' : null,
      photos: photo ? [`sam/${id}/0.jpg`] : [],
      foods: [rice, chicken],
    }),
  });
};

const known = ProfileSaved.make({
  profile: {
    sex: 'female',
    birthYear: 1990,
    heightCm: 168,
    weightKg: 75,
    activityLevel: 'light',
    goal: 'lose',
    rateKgPerWeek: 0.25,
    targetWeightKg: 68,
    timeZone: 'Europe/London',
    expecting: false,
    skippedMoments: [],
  },
});

const start = [Story.clock('2026-12-21T12:05:00Z'), asSam] as const;

/** Runs a story, then looks at what the model was asked. */
const thenSee = <E, R>(told: Effect.Effect<void, E, R>, look: () => void) => Effect.andThen(told, Effect.sync(look));

describe('ReadingPlate, a new meal', () => {
  it.effect('shows each food of a photo as it comes, then the meal', () => {
    const { photos, story } = reading({ photo: says(part(riceItem), part(chickenItem), done()) });
    const aim = photoOf('m-1', { note: 'no sauce' });
    return thenSee(
      story(
        ...start,
        Story.given(Body.ref(sam), known),
        Story.given(Day.ref(dayOf(sam, '2026-12-20')), logged(rice)),
        ask({ aim }),
        ...photoArrives(),
        Story.then(day, asked({ aim }), begun(), spotted(rice), spotted(chicken), landed({ photo: true })),
        Story.then(account, reserved()),
        Story.view(DaySheet, day, (sheet) => {
          expect(sheet.reading).toEqual([]);
          expect(sheet.meals).toHaveLength(1);
        }),
        // Its deadline finds nothing left to close.
        Story.advance('5 minutes'),
        Story.then(day),
        Story.then(account),
      ),
      () => {
        expect(photos).toHaveLength(1);
        expect(photos[0]).toMatchObject({
          person: sam,
          language: 'en',
          image: plate,
          mediaType: 'image/jpeg',
          eatenAt: noon,
          note: 'no sauce',
          record: { timeZone: 'Europe/London', meals: [{ title: 'Rice and chicken' }] },
        });
        expect(photos[0]).not.toHaveProperty('depth');
      },
    );
  });

  it.effect('tells the model how far the plate was', () => {
    const { photos, story } = reading({ photo: says(done()) });
    const depth = { distanceCm: 40, frameWidthCm: 30 };
    const aim = { ...photoOf('m-1'), evidence: { ...photoOf('m-1').evidence, depth } };
    return thenSee(
      story(
        ...start,
        ask({ aim }),
        ...photoArrives(),
        Story.then(day, asked({ aim }), begun(), landed({ photo: true })),
        Story.then(account, reserved()),
      ),
      () => {
        expect(photos[0]).toMatchObject({ depth });
        expect(photos[0]).not.toHaveProperty('note');
      },
    );
  });

  it.effect('takes back the foods shown when the model starts over', () => {
    const { story } = reading({ photo: says(part(chickenItem), restarted, part(riceItem), part(chickenItem), done()) });
    const aim = photoOf('m-1');
    return story(
      ...start,
      ask({ aim }),
      ...photoArrives(),
      Story.then(
        day,
        asked({ aim }),
        begun(),
        spotted(chicken),
        begun(),
        spotted(rice),
        spotted(chicken),
        landed({ photo: true }),
      ),
      Story.then(account, reserved()),
    );
  });

  it.effect('reads two photos side by side', () => {
    const { story } = reading({ photo: says(part(riceItem), done()) });
    const [first, second] = [photoOf('m-1'), photoOf('m-2')];
    return story(
      ...start,
      ask({ aim: first }),
      Story.then(day, asked({ aim: first }), begun()),
      Story.call('first', PhotoStore.read, { key: 'sam/m-1/0.jpg' }),
      ask({ aim: second, readingId: 'r-2', mealId: 'm-2' }),
      Story.then(day, asked({ aim: second, readingId: 'r-2', mealId: 'm-2' }), begun('r-2')),
      Story.call('second', PhotoStore.read, { key: 'sam/m-2/0.jpg' }),
      Story.succeed('second', PhotoStore.read, plate),
      Story.then(day, spotted(rice, 'r-2'), landed({ id: 'm-2', photo: true })),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.reading).toMatchObject([{ id: 'r-1', foods: [], failed: null }]);
      }),
      Story.succeed('first', PhotoStore.read, plate),
      Story.then(day, spotted(rice), landed({ photo: true })),
      Story.then(account, reserved(), reserved('r-2')),
    );
  });

  it.effect('reads a sentence', () => {
    const { story, texts } = reading({ text: () => Effect.succeed(estimated()) });
    return thenSee(
      story(...start, ask({ aim: words }), Story.then(day, asked({ aim: words }), begun(), landed({})), Story.then(account, reserved())),
      () => {
        // Nothing is known of them yet: the clock is the one the app stands in with.
        const record = { timeZone: 'Europe/Paris', corrections: [], meals: [], fixes: [] };
        expect(texts).toEqual([{ person: sam, language: 'en', text: 'rice and chicken', eatenAt: noon, record }]);
      },
    );
  });

  it.effect('costs nothing when the same was asked before', () => {
    const { story, texts } = reading({ remembered: () => Effect.succeedSome(estimated()) });
    return thenSee(
      story(
        ...start,
        ask({ aim: words }),
        Story.then(day, asked({ aim: words }), begun(), landed({})),
        Story.then(account, reserved(), returned()),
        // Its name is free again, and starts a reading of its own.
        Story.when(RemoveMeal.make({ day: monday, mealId: 'm-1' })),
        Story.then(day, MealRemoved.make({ mealId: 'm-1', photos: [], unread: [] })),
        ask({ aim: words }),
        Story.then(day, asked({ aim: words }), begun(), landed({})),
        Story.then(account, reserved(), returned()),
      ),
      () => expect(texts).toEqual([]),
    );
  });
});

describe('ReadingPlate, the hour of a meal', () => {
  const at = (date: string, time: string) => Date.parse(`${date}T${time}:00.000Z`);
  const breakfast = (id: string, eatenAt: number) =>
    MealLogged.make({ meal: { ...logged(rice).meal, id, eatenAt, mealType: 'breakfast' } });
  /** Breakfast at five to seven in London on each of the days before. */
  const early = Arr.makeBy(3, (back) => {
    const date = `2026-12-${20 - back}`;
    return Story.given(Day.ref(dayOf(sam, date)), breakfast(`b-${back}`, at(date, '06:55')));
  });
  const late = reading({ text: () => Effect.succeed(estimated({ mealType: 'breakfast' })) });
  const lands = (eatenAt: number) => landed({ eatenAt, mealType: 'breakfast' });

  it.effect('puts a breakfast told at noon at the hour they usually have it', () =>
    late.story(
      ...start,
      Story.given(Body.ref(sam), known),
      ...early,
      ask({ aim: words }),
      Story.then(day, asked({ aim: words }), begun(), lands(at('2026-12-21', '06:55'))),
      Story.then(account, reserved()),
    ),
  );

  it.effect("puts it beside that day's own breakfast when there is one", () =>
    late.story(
      ...start,
      Story.given(Body.ref(sam), known),
      ...early,
      Story.given(day, breakfast('b-0', at('2026-12-21', '08:20'))),
      ask({ aim: words }),
      Story.then(day, asked({ aim: words }), begun(), lands(at('2026-12-21', '08:20'))),
      Story.then(account, reserved()),
    ),
  );

  it.effect('takes a sensible hour from someone whose hours are not known', () =>
    late.story(
      ...start,
      Story.given(Body.ref(sam), known),
      ask({ aim: words }),
      Story.then(day, asked({ aim: words }), begun(), lands(at('2026-12-21', '08:30'))),
      Story.then(account, reserved()),
    ),
  );
});

describe('ReadingPlate, on a meal that is there', () => {
  it.effect('adds the foods a sentence names, and leaves the rest of the meal', () => {
    const flan = { name: 'Flan', hidden: false, portion: portion({ kcal: 200 }) };
    const { story, texts } = reading({ foods: () => Effect.succeedSome([flan]) });
    return thenSee(
      story(
        ...start,
        Story.given(day, lunchLogged),
        ask({ aim: more, eatenAt: noon + 60_000 }),
        Story.then(
          day,
          asked({ aim: more, eatenAt: noon + 60_000 }),
          begun(),
          FoodsAdded.make({
            mealId: 'm-1',
            readingId: 'r-1',
            items: [{ ...food({ name: 'Flan', kcal: 200, confidence: 1 }), id: 'm-1.2', unscaled: null }],
            nextLine: 3,
          }),
        ),
        Story.then(account, reserved()),
        Story.view(DaySheet, day, (sheet) => {
          expect(sheet.reading).toEqual([]);
          expect(sheet.meals).toMatchObject([{ title: 'Rice and chicken', model: 'a-model', spread: 0.1, eatenAt: noon }]);
        }),
      ),
      () => expect(texts).toMatchObject([{ text: 'and a flan', eatenAt: noon }]),
    );
  });

  it.effect.each([
    { what: 'none', foods: Option.none() },
    { what: 'an empty list', foods: Option.some([]) },
  ])('says there was no food in it when the model finds $what', ({ foods }) => {
    const { story } = reading({ foods: () => Effect.succeed(foods) });
    return story(
      ...start,
      Story.given(day, lunchLogged),
      ask({ aim: more }),
      Story.then(day, asked({ aim: more }), begun(), failed('no_food')),
      Story.then(account, reserved(), wasted()),
    );
  });

  it.effect('writes the meal anew from what was said of it, with its first photo in sight', () => {
    const big = estimated({ title: 'A big plate', items: [riceItem], uncertainty: 0.3 });
    const { corrections, story } = reading({ correction: () => Effect.succeed(big) });
    return thenSee(
      story(
        ...start,
        Story.given(Body.ref(sam), known),
        Story.given(day, lunchLogged),
        ask({ aim: correction }),
        ...photoArrives(),
        Story.then(
          day,
          asked({ aim: correction }),
          begun(),
          MealCorrected.make({
            mealId: 'm-1',
            readingId: 'r-1',
            words: 'it was a bigger plate',
            title: 'A big plate',
            mealType: 'lunch',
            spread: 0.3,
            items: [{ ...rice, id: 'm-1.2', unscaled: null }],
            nextLine: 3,
          }),
        ),
        Story.then(account, reserved()),
      ),
      () =>
        expect(corrections).toEqual([
          {
            person: sam,
            language: 'en',
            previous: toEstimation(lunchLogged.meal),
            correction: 'it was a bigger plate',
            eatenAt: noon,
            timeZone: 'Europe/London',
            image: plate,
          },
        ]),
    );
  });

  it.effect('keeps what was done to the meal while the model was reading it, and says so', () => {
    const { story } = reading({ correction: () => Effect.succeed(estimated({ title: 'Twice the rice' })) });
    const wine = food({ name: 'Wine', kcal: 120, confidence: 1 });
    return story(
      ...start,
      Story.given(day, lunchLogged),
      ask({ aim: correction }),
      Story.call(PhotoStore.read, { key: 'sam/m-1/0.jpg' }),
      // The writes that waited behind the question arrive a moment after it.
      Story.when(RemoveMealItem.make({ day: monday, mealId: 'm-1', itemId: 'm-1.1' })),
      Story.when(AddFoods.make({ day: monday, mealId: 'm-1', items: [{ name: 'Wine', hidden: false, portion: wine.portion }] })),
      Story.succeed(PhotoStore.read, plate),
      Story.then(
        day,
        asked({ aim: correction }),
        begun(),
        MealItemRemoved.make({ mealId: 'm-1', itemId: 'm-1.1', said: saidOf(chicken), choice: false }),
        FoodsAdded.make({ mealId: 'm-1', readingId: null, items: [{ ...wine, id: 'm-1.2', unscaled: null }], nextLine: 3 }),
        failed('changed'),
      ),
      Story.then(account, reserved(), wasted()),
      // Asked again, it reads the meal as it is now.
      ask({ aim: correction, readingId: 'r-2' }),
      ...photoArrives(),
      Story.then(
        day,
        asked({ aim: correction, readingId: 'r-2' }),
        begun('r-2'),
        MealCorrected.make({
          mealId: 'm-1',
          readingId: 'r-2',
          words: 'it was a bigger plate',
          title: 'Twice the rice',
          mealType: 'lunch',
          spread: 0.2,
          items: [
            { ...rice, id: 'm-1.3', unscaled: null },
            { ...chicken, id: 'm-1.4', unscaled: null },
          ],
          nextLine: 5,
        }),
      ),
      Story.then(account, reserved('r-2')),
    );
  });

  it.effect('puts right a meal without a photo, or whose photo is gone', () => {
    const { corrections, story } = reading({ correction: () => Effect.succeed(estimated({ notFood: true })) });
    const typed = MealLogged.make({ meal: { ...lunchLogged.meal, photos: [] } });
    const lost = MealLogged.make({ meal: { ...lunchLogged.meal, id: 'lost', photos: ['sam/lost/0.jpg', 'sam/lost/1.jpg'] } });
    return thenSee(
      story(
        ...start,
        Story.given(day, typed, lost),
        ask({ aim: correction }),
        // Said not to be food, it stays the meal it was.
        Story.then(day, asked({ aim: correction }), begun(), failed('no_food')),
        ask({ aim: correction, readingId: 'r-2', mealId: 'lost' }),
        Story.call(PhotoStore.read, { key: 'sam/lost/0.jpg' }),
        Story.succeed(PhotoStore.read, null),
        Story.then(day, asked({ aim: correction, readingId: 'r-2', mealId: 'lost' }), begun('r-2'), failed('no_food', 'r-2')),
        Story.then(account, reserved(), wasted(), reserved('r-2'), wasted('r-2')),
        Story.view(DaySheet, day, (sheet) => expect(sheet.meals).toEqual([typed.meal, lost.meal])),
      ),
      () => {
        expect(corrections).toHaveLength(2);
        for (const request of corrections) expect(request).not.toHaveProperty('image');
      },
    );
  });
});

describe('an analysis nothing came of', () => {
  it.effect('is given back once when there was no food', () => {
    const { story } = reading({ photo: says(part(riceItem), done({ notFood: true })) });
    const aim = photoOf('m-1');
    return story(
      ...start,
      ask({ aim }),
      ...photoArrives(),
      Story.then(day, asked({ aim }), begun(), spotted(rice), failed('no_food')),
      Story.then(account, reserved(), wasted()),
      Story.when(DismissReading.make({ day: monday, readingId: 'r-1' })),
      Story.then(day, MealRemoved.make({ mealId: 'm-1', photos: ['sam/m-1/0.jpg'], unread: [] })),
      Story.advance('5 minutes'),
      Story.then(day),
      Story.then(account),
    );
  });

  it.effect('is given back five times a day, not without end: each one was paid to the model', () => {
    const { story, texts } = reading({ text: () => Effect.succeed(estimated({ notFood: true })) });
    const name = (at: number) => ({ readingId: `r-${at}`, mealId: `m-${at}` });
    const read = (at: number, ...returnedTo: readonly AnalysisReturned[]) => [
      ask({ aim: words, ...name(at) }),
      Story.then(day, asked({ aim: words, ...name(at) }), begun(`r-${at}`), failed('no_food', `r-${at}`)),
      Story.then(account, reserved(`r-${at}`), ...returnedTo),
    ];
    const refused = (at: number) => [
      ask({ aim: words, ...name(at) }),
      Story.rejected(QuotaExhausted.make({ resetsAt: Date.UTC(2026, 11, 22) })),
    ];
    return thenSee(
      story(
        ...start,
        ...Arr.flatMap([1, 2, 3, 4, 5], (at) => read(at, wasted(`r-${at}`))),
        ...Arr.flatMap([6, 7, 8], (at) => read(at)),
        ...Arr.flatMap([9, 10], refused),
      ),
      () => expect(texts).toHaveLength(8),
    );
  });

  it.effect('was never taken from someone who pays', () => {
    const { story } = reading({ text: () => Effect.succeed(estimated({ notFood: true })) });
    return story(
      ...start,
      Story.given(account, PlanStarted.make({ product: 'yearly', paidUntil: null, saidAt: noon })),
      ask({ aim: words }),
      Story.then(day, asked({ aim: words }), begun(), failed('no_food')),
      Story.then(account),
    );
  });

  const codes: readonly { readonly code: AiCode; readonly reason: EstimateFailed['reason'] }[] = [
    { code: 'ai_unreadable', reason: 'unreadable' },
    { code: 'ai_rate_limited', reason: 'unavailable' },
    { code: 'ai_credential_invalid', reason: 'unavailable' },
    { code: 'ai_overloaded', reason: 'unavailable' },
    { code: 'ai_failed', reason: 'unavailable' },
    { code: 'ai_used_up', reason: 'used_up' },
  ];
  it.effect.each(codes)('is given back on $code, even after a food was shown', ({ code, reason }) => {
    const { story } = reading({
      photo: () => Stream.concat(Stream.succeed(part(riceItem)), Stream.fail(AiFailure.make({ code }))),
    });
    const aim = photoOf('m-1');
    return story(
      ...start,
      ask({ aim }),
      ...photoArrives(),
      Story.then(day, asked({ aim }), begun(), spotted(rice), failed(reason)),
      Story.then(account, reserved(), returned(undefined, code === 'ai_unreadable')),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.meals).toEqual([]);
        expect(sheet.reading).toMatchObject([{ id: 'r-1', failed: reason }]);
      }),
    );
  });

  it.effect('is given back when the photo is gone, and the model is not asked', () => {
    const { photos, story } = reading({});
    const aim = photoOf('m-1');
    return thenSee(
      story(
        ...start,
        ask({ aim }),
        Story.call(PhotoStore.read, { key: 'sam/m-1/0.jpg' }),
        Story.succeed(PhotoStore.read, null),
        Story.then(day, asked({ aim }), begun(), failed('unreadable')),
        Story.then(account, reserved(), wasted()),
      ),
      () => expect(photos).toEqual([]),
    );
  });

  it.effect('is given back at the deadline, and what comes after is ignored', () => {
    const { story } = reading({ photo: says(part(riceItem), done()) });
    const aim = photoOf('m-1');
    return story(
      ...start,
      ask({ aim }),
      Story.then(day, asked({ aim }), begun()),
      Story.call(PhotoStore.read, { key: 'sam/m-1/0.jpg' }),
      Story.advance('299 seconds'),
      Story.then(day),
      Story.advance('1 second'),
      Story.then(day, failed('unavailable')),
      Story.then(account, reserved(), returned()),
      Story.succeed(PhotoStore.read, plate),
      Story.then(day),
      Story.then(account),
    );
  });

  it.effect('is given back for a meal removed before any food came, which stays removed', () => {
    const { story } = reading({ photo: says(part(riceItem), done()) });
    const aim = photoOf('m-1');
    return story(
      ...start,
      ask({ aim }),
      Story.then(day, asked({ aim }), begun()),
      Story.call(PhotoStore.read, { key: 'sam/m-1/0.jpg' }),
      Story.when(RemoveMeal.make({ day: monday, mealId: 'm-1' })),
      Story.then(day, MealRemoved.make({ mealId: 'm-1', photos: ['sam/m-1/0.jpg'], unread: ['r-1'] })),
      Story.then(account, reserved(), wasted()),
      Story.succeed(PhotoStore.read, plate),
      Story.then(day),
      Story.view(DaySheet, day, { meals: [], reading: [] }),
      Story.then(account),
    );
  });

  it.effect('is given back for a meal then written by hand, unless a food was shown', () => {
    const { story } = reading({});
    const aim = photoOf('m-1');
    const byHand = { mealId: 'm-1', eatenAt: noon, mealType: 'lunch', source: 'manual', title: 'Rice', spread: 0 } as const;
    const overtaken = (unread: boolean, ...shown: readonly FoodSpotted[]) =>
      story(
        ...start,
        Story.given(account, reserved()),
        Story.given(day, asked({ aim }), begun(), ...shown),
        Story.when(LogMeal.make({ day: monday, ...byHand, photos: [], items: [rice] })),
        Story.then(
          day,
          ReadingDismissed.make({ readingId: 'r-1', unread }),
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
        Story.then(account, ...(unread ? [wasted()] : [])),
      );
    return Effect.andThen(overtaken(true), overtaken(false, spotted(rice)));
  });

  it.effect('is given back for a correction dismissed, or left behind by its meal', () => {
    const { story } = reading({ correction: () => Effect.succeed(estimated()) });
    const aim = correction;
    return story(
      ...start,
      Story.given(day, lunchLogged),
      ask({ aim }),
      Story.then(day, asked({ aim }), begun()),
      Story.call('first', PhotoStore.read, {}),
      Story.when(DismissReading.make({ day: monday, readingId: 'r-1' })),
      Story.then(day, ReadingDismissed.make({ readingId: 'r-1', unread: true })),
      Story.then(account, reserved(), wasted()),
      ask({ aim, readingId: 'r-2' }),
      Story.then(day, asked({ aim, readingId: 'r-2' }), begun('r-2')),
      Story.call('second', PhotoStore.read, {}),
      Story.when(MoveMeal.make({ from: monday, to: tuesday, mealId: 'm-1', eatenAt: noon + DAY_MS, mealType: 'lunch' })),
      Story.then(day, MealMovedAway.make({ mealId: 'm-1', to: tuesday, unread: ['r-2'] })),
      Story.then(Day.ref(tuesday), MealLogged.make({ meal: { ...lunchLogged.meal, eatenAt: noon + DAY_MS } })),
      Story.then(account, reserved('r-2'), wasted('r-2')),
      Story.succeed('first', PhotoStore.read, plate),
      Story.succeed('second', PhotoStore.read, plate),
      Story.then(day),
    );
  });
});
