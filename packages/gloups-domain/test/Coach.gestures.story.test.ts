import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { Account } from '../src/Account/Account.aggregate.ts';
import { AnalysisReserved } from '../src/Account/ReserveAnalysis.command.ts';
import { AnalysisReturned } from '../src/Account/ReturnAllowance.command.ts';
import type { ActionRefused, CoachActions, CoachMeal } from '../src/Ai/CoachActions.ts';
import type { Estimated } from '../src/Ai/Estimation.ts';
import { AiFailure } from '../src/Ai/Failure.ts';
import type { CorrectionRequest, MealReader, TextRequest } from '../src/Ai/MealReader.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { ProfileSaved } from '../src/Body/SaveProfile.command.ts';
import { SetTimeZone } from '../src/Body/SetTimeZone.command.ts';
import { HealthSynced } from '../src/Body/SyncHealth.command.ts';
import { CoachThread } from '../src/Coach/CoachThread.aggregate.ts';
import { CoachTurn } from '../src/Coach/CoachTurn.aggregate.ts';
import { CoachTurnSheet } from '../src/Coach/CoachTurnSheet.view.ts';
import { Conversation } from '../src/Coach/Conversation.view.ts';
import { type Gesture, KeepCoachGesture, MealChanged, MealTouched } from '../src/Coach/KeepCoachGesture.command.ts';
import { CoachAnalysisReserved, ReserveCoachAnalysis } from '../src/Coach/ReserveCoachAnalysis.command.ts';
import { SetLever } from '../src/Coach/SetLever.command.ts';
import { TurnClosed } from '../src/Coach/TurnClosed.rejection.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { LogMeal, MealLogged } from '../src/Day/LogMeal.command.ts';
import { linesOf, newMeal, plateOf } from '../src/Day/Meal.ts';
import { MealNotFound } from '../src/Day/MealNotFound.rejection.ts';
import { MealCorrected } from '../src/Day/RecordEstimate.command.ts';
import { MealRemoved, RemoveMeal } from '../src/Day/RemoveMeal.command.ts';
import { PhotoStore } from '../src/PhotoStore.external.ts';
import { DAY_MS } from '../src/rules/calendar.ts';
import type { Food } from '../src/rules/meal.ts';
import { ask, asked, asks, began, cafe, coach, does, one, reserved, said, two, wentBy } from './Coach.fixtures.ts';
import { asSam, noon, rice, sam } from './Day.fixtures.ts';
import { eaten, meal } from './Journal.fixtures.ts';

const turn = CoachTurn.ref(one);
const thread = CoachThread.ref(sam);
const account = Account.ref(sam);
const today = Day.ref(dayOf(sam, '2026-12-21'));
const yesterday = Day.ref(dayOf(sam, '2026-12-20'));
const anyProfile = {
  sex: 'female',
  birthYear: 1990,
  heightCm: 168,
  weightKg: 70,
  activityLevel: 'light',
  goal: 'maintain',
  rateKgPerWeek: 0,
  targetWeightKg: null,
  expecting: false,
  skippedMoments: [],
} as const;
const start = [Story.clock(noon), asSam] as const;

const milk: Food = {
  name: 'Café au lait',
  hidden: false,
  confidence: 0.8,
  alternatives: [],
  portion: { quantity: 200, unit: 'ml', grams: 200, kcal: 90, proteinG: 4, carbG: 8, fatG: 4, fiberG: 1.2, alcoholG: 0 },
};
/** The café the coach logs, as the day keeps it. */
const logged = ({ eatenAt = noon, id = 'coach_one_0' } = {}) =>
  MealLogged.make({
    meal: newMeal({
      id,
      eatenAt,
      mealType: 'snack',
      source: 'text',
      title: 'Café au lait',
      model: 'a-model',
      spread: 0.12,
      scale: null,
      photos: [],
      foods: [milk],
    }),
  });
const coffee = { id: 'coach_one_0', title: 'Café au lait', totalKcal: 90, action: 'logged' } as const;
const touched = (meal: Partial<CoachMeal> = {}, callId = 'call-1') =>
  MealTouched.make({ callId, meal: { ...coffee, ...meal } });
const analysis = (callId = 'call-1') => AnalysisReserved.make({ runId: `${one}/${callId}`, on: '2026-12-21' });
const setAside = (callId = 'call-1') => CoachAnalysisReserved.make({ callId });
const returned = (wasted: boolean) => AnalysisReturned.make({ runId: `${one}/call-1`, wasted });

type Actions = CoachActions['Service'];
/** A gesture, told as the title of the meal it touched, or as why it was refused. */
const told = (gesture: (actions: Actions) => Effect.Effect<CoachMeal, ActionRefused>) =>
  does((actions) =>
    gesture(actions).pipe(
      Effect.match({ onSuccess: ({ action, title }) => `${title} ${action}`, onFailure: ({ reason }) => reason }),
    ),
  );
const reading = (estimated: Estimated = cafe): Partial<MealReader['Service']> => ({ text: () => Effect.succeed(estimated) });
const logs = told((actions) => actions.logMeal({ description: 'un café au lait' }, 'call-1'));

/** The question, what the turn records of the gesture, and what the coach says of it. */
const turns = (text: string, ...events: Parameters<typeof Story.then<typeof CoachTurn>>[1][]) => [
  Story.then(turn, asked(), began(), ...events, said({ text })),
  Story.then(thread, ...wentBy(one)),
];

describe('logMeal', () => {
  it.effect('logs what the person said, for one analysis, and shows it on the turn', () =>
    coach({ voice: logs, reader: reading() })(
      ...start,
      ask(one),
      ...turns('Café au lait logged', setAside(), touched()),
      Story.then(account, reserved(one), analysis()),
      Story.then(today, logged()),
      Story.view(CoachTurnSheet, turn, { status: 'answered', meals: [coffee] }),
      Story.view(Conversation, sam, ({ turns: [last] }) =>
        expect(last?.meals).toEqual([{ ...coffee, undone: false }]),
      ),
    ),
  );

  it.effect('reads the sentence with what they eat, at the time they said', () => {
    const heard: TextRequest[] = [];
    // Half past eight in Paris.
    const morning = Date.UTC(2026, 11, 20, 7, 30);
    return coach({
      voice: told((actions) => actions.logMeal({ description: 'hier matin', daysAgo: 1, time: '08:30' }, 'call-1')),
      reader: {
        text: (request) => {
          heard.push(request);
          return Effect.succeed(cafe);
        },
      },
    })(
      ...start,
      Story.given(today, ...eaten({ id: 'm-1', eatenAt: noon - 1, title: 'Soupe' })),
      ask(one),
      ...turns('Café au lait logged', setAside(), touched()),
      Story.then(account, reserved(one), analysis()),
      Story.then(yesterday, logged({ eatenAt: morning })),
      Story.state(turn, () =>
        expect(heard[0]).toMatchObject({
          person: sam,
          language: 'fr',
          text: 'hier matin',
          eatenAt: morning,
          record: { timeZone: 'Europe/Paris', meals: [{ title: 'Soupe' }] },
        }),
      ),
    );
  });

  it.effect('files it on the day the phone shows, wherever they travelled since the profile was made', () => {
    // Half past nine in the evening in New York, and the day after in Paris.
    const evening = Date.UTC(2026, 11, 22, 2, 30);
    const profile = { ...anyProfile, timeZone: 'Europe/Paris' };
    const body = Body.ref(sam);
    return coach({ voice: logs, reader: reading(cafe) })(
      Story.clock(evening),
      asSam,
      Story.given(body, ProfileSaved.make({ profile })),
      Story.when(SetTimeZone.make({ person: sam, timeZone: 'America/New_York' })),
      Story.then(body, ProfileSaved.make({ profile: { ...profile, timeZone: 'America/New_York' } })),
      ask(one),
      ...turns('Café au lait logged', setAside(), touched()),
      Story.then(account, reserved(one), AnalysisReserved.make({ runId: `${one}/call-1`, on: '2026-12-22' })),
      Story.then(today, logged({ eatenAt: evening })),
    );
  });

  it.effect('puts a meal told late at the hour it belongs to', () =>
    coach({ voice: logs, reader: reading({ ...cafe, estimation: { ...cafe.estimation, mealType: 'breakfast' } }) })(
      ...start,
      Story.given(today, ...eaten({ id: 'm-1', eatenAt: noon - 4 * 3_600_000, mealType: 'breakfast' })),
      ask(one),
      ...turns('Café au lait logged', setAside(), touched()),
      Story.then(account, reserved(one), analysis()),
      Story.then(
        today,
        MealLogged.make({
          meal: { ...logged({ eatenAt: noon - 4 * 3_600_000 }).meal, mealType: 'breakfast' },
        }),
      ),
    ),
  );

  it.effect('keeps every meal of a turn, each made once however often the model asks for it', () =>
    coach({
      voice: does((actions) =>
        Effect.gen(function* () {
          const first = yield* actions.logMeal({ description: 'un café' }, 'call-1');
          const second = yield* actions.logMeal({ description: 'un autre' }, 'call-2');
          const again = yield* actions.logMeal({ description: 'un café' }, 'call-1');
          return Arr.join([first.id, second.id, again.id], ' ');
        }),
      ),
      reader: { remembered: () => Effect.succeedSome(cafe) },
    })(
      ...start,
      ask(one),
      ...turns('coach_one_0 coach_one_1 coach_one_0', touched(), touched({ id: 'coach_one_1' }, 'call-2')),
      Story.then(account, reserved(one)),
      Story.then(today, logged(), logged({ id: 'coach_one_1' })),
    ),
  );

  it.effect('costs no analysis when someone asked the same before, even with none left', () =>
    coach({ voice: logs, reader: { remembered: () => Effect.succeedSome(cafe) } })(
      ...start,
      Story.given(account, analysis('a'), analysis('b'), analysis('c')),
      ask(one),
      ...turns('Café au lait logged', touched()),
      Story.then(account, reserved(one)),
      Story.then(today, logged()),
    ),
  );

  it.effect('is refused once the free analyses of the day are spent, and the coach answers all the same', () =>
    coach({ voice: logs })(
      ...start,
      Story.given(account, analysis('a'), analysis('b'), analysis('c')),
      ask(one),
      ...turns('quota_exhausted'),
      Story.then(account, reserved(one)),
    ),
  );

  it.effect('gives the analysis back when there was no food in it, or no answer', () =>
    Effect.gen(function* () {
      const story = (reader: Partial<MealReader['Service']>, reason: string, wasted: boolean) =>
        coach({ voice: logs, reader })(
          ...start,
          ask(one),
          // The turn gives it back once more when it ends, which changes nothing.
          Story.then(turn, asked(), began(), setAside(), said({ text: reason, unspent: [`${one}/call-1`] })),
          Story.then(thread, ...wentBy(one)),
          Story.then(account, reserved(one), analysis(), returned(wasted)),
        );
      yield* story(reading({ ...cafe, estimation: { ...cafe.estimation, notFood: true } }), 'no_food', true);
      yield* story({ text: () => AiFailure.make({ code: 'ai_overloaded' }) }, 'failed', false);
    }),
  );
});

describe('fixMeal', () => {
  const fixes = (mealId?: string) =>
    told((actions) => actions.fixMeal({ correction: 'sans sucre', ...(mealId === undefined ? {} : { mealId }) }, 'call-1'));
  const corrected = (id: string, nextLine = 2) =>
    MealCorrected.make({
      mealId: id,
      readingId: null,
      words: 'sans sucre',
      title: 'Café au lait',
      mealType: 'snack',
      spread: 0.12,
      items: linesOf({ meal: { id, nextLine: nextLine - 1, scaleFactor: 1, eatenShare: 1 }, foods: [milk] }),
      nextLine,
    });
  const reader = { correction: () => Effect.succeed(cafe) };

  it.effect('puts right the meal eaten last when none is named, from what it holds', () => {
    const heard: CorrectionRequest[] = [];
    return coach({
      voice: fixes(),
      reader: {
        correction: (request) => {
          heard.push(request);
          return Effect.succeed(cafe);
        },
      },
    })(
      ...start,
      Story.given(
        today,
        ...eaten({ id: 'm-2', eatenAt: noon - 1, title: 'Soupe' }, { id: 'm-1', eatenAt: noon - 2 }),
      ),
      ask(one),
      ...turns('Café au lait fixed', setAside(), touched({ id: 'm-2', action: 'fixed' })),
      Story.then(account, reserved(one), analysis()),
      Story.then(today, corrected('m-2')),
      Story.state(turn, () => {
        expect(heard[0]).toMatchObject({
          person: sam,
          language: 'fr',
          correction: 'sans sucre',
          eatenAt: noon - 1,
          timeZone: 'Europe/Paris',
          previous: { title: 'Soupe', items: [{ name: 'Rice', kcal: 180 }] },
        });
        expect(heard[0]).not.toHaveProperty('image');
      }),
    );
  });

  it.effect('looks for it on the days before when nothing was eaten today', () =>
    coach({ voice: fixes(), reader })(
      ...start,
      Story.given(yesterday, ...eaten({ id: 'm-1', eatenAt: noon - DAY_MS })),
      ask(one),
      ...turns('Café au lait fixed', setAside(), touched({ id: 'm-1', action: 'fixed' })),
      Story.then(account, reserved(one), analysis()),
      Story.then(yesterday, corrected('m-1')),
    ),
  );

  it.effect('puts right the one it is pointed at rather than the last, with its photo', () =>
    coach({ voice: fixes('m-1'), reader })(
      ...start,
      Story.given(yesterday, ...eaten({ id: 'm-1', eatenAt: noon - DAY_MS, photos: ['sam/m-1/0.jpg'] })),
      Story.given(today, ...eaten({ id: 'm-2', eatenAt: noon })),
      ask(one),
      Story.call(PhotoStore.read, { key: 'sam/m-1/0.jpg' }),
      Story.succeed(PhotoStore.read, new Uint8Array([1, 2, 3])),
      ...turns('Café au lait fixed', setAside(), touched({ id: 'm-1', action: 'fixed' })),
      Story.then(account, reserved(one), analysis()),
      Story.then(yesterday, corrected('m-1')),
    ),
  );

  it.effect('finds no meal that is not there, whether it is named or not, and asks the model nothing', () =>
    Effect.forEach([undefined, 'm-9'], (mealId) =>
      coach({ voice: fixes(mealId) })(
        ...start,
        ...(mealId === undefined ? [] : [Story.given(today, ...eaten({ id: 'm-1', eatenAt: noon }))]),
        ask(one),
        ...turns('meal_not_found'),
        Story.then(account, reserved(one)),
      ),
      { concurrency: 1, discard: true },
    ),
  );
});

describe('removeMeal', () => {
  it.effect('takes the last one out with its photos, and the thread remembers an addition as undone', () =>
    coach({
      voice: ({ question }) =>
        question === 'note'
          ? logs()
          : told((actions) => actions.removeMeal({}, 'call-9'))(),
      reader: { remembered: () => Effect.succeedSome(cafe) },
    })(
      ...start,
      asks({ turn: one, message: 'note' }),
      Story.then(turn, asked('note'), began(), touched(), said({ text: 'Café au lait logged' })),
      Story.then(account, reserved(one)),
      Story.then(thread, ...wentBy(one)),
      Story.then(today, logged()),
      ask(two),
      Story.then(
        CoachTurn.ref(two),
        asked(),
        began(),
        touched({ action: 'removed' }, 'call-9'),
        said({ text: 'Café au lait removed' }),
      ),
      Story.then(account, reserved(two)),
      Story.then(thread, ...wentBy(two)),
      Story.then(today, MealRemoved.make({ mealId: 'coach_one_0', photos: [], unread: [] })),
      Story.view(Conversation, sam, ({ turns: thread }) =>
        expect(Arr.map(thread, ({ meals }) => meals)).toEqual([
          [{ ...coffee, action: 'removed', undone: false }],
          [{ ...coffee, undone: true }],
        ]),
      ),
    ),
  );

  it.effect('finds nothing to take out of an empty journal', () =>
    coach({ voice: told((actions) => actions.removeMeal({}, 'call-1')) })(
      ...start,
      ask(one),
      ...turns('meal_not_found'),
      Story.then(account, reserved(one)),
    ),
  );

  it.effect('by hand marks the addition undone too, and logging it again marks it as there', () => {
    const undone = (expected: boolean) =>
      Story.view(Conversation, sam, ({ turns: [last] }) => expect(last?.meals).toEqual([{ ...coffee, undone: expected }]));
    const { id: mealId, items, model: _model, scale: _scale, ...again } = logged().meal;
    return coach()(
      ...start,
      Story.given(turn, asked(), began(), touched(), said({ text: 'Noté.' })),
      Story.given(today, logged()),
      Story.when(RemoveMeal.make({ day: today.id, mealId })),
      Story.then(today, MealRemoved.make({ mealId, photos: [], unread: [] })),
      undone(true),
      Story.when(LogMeal.make({ ...again, day: today.id, mealId, items })),
      Story.then(today, MealLogged.make({ meal: { ...logged().meal, model: null } })),
      undone(false),
    );
  });
});

describe('what the coach reads further back', () => {
  it.effect('is as many days as it asks for, today last, with what was just logged', () => {
    const lines: string[] = [];
    return coach({
      voice: does((actions) =>
        Effect.gen(function* () {
          yield* actions.logMeal({ description: 'un café' }, 'call-1');
          const days = yield* actions.readDays(90);
          lines.splice(0, lines.length, ...Arr.map(days, ({ consumedKcal, date }) => `${date} ${consumedKcal}`));
          return 'Vu.';
        }),
      ),
      reader: { remembered: () => Effect.succeedSome(cafe) },
    })(
      Story.clock(noon),
      Story.given(Day.ref(dayOf(sam, '2026-09-23')), ...eaten({ id: 'm-0', eatenAt: noon - 89 * DAY_MS })),
      Story.given(yesterday, ...eaten({ id: 'm-1', eatenAt: noon - DAY_MS })),
      asSam,
      ask(one),
      ...turns('Vu.', touched()),
      Story.then(account, reserved(one)),
      Story.then(today, logged()),
      Story.state(turn, () => {
        expect(lines).toHaveLength(90);
        expect(lines[0]).toBe('2026-09-23 180');
        expect(Arr.takeRight(lines, 2)).toEqual(['2026-12-20 180', '2026-12-21 90']);
      }),
    );
  });

  it.effect('is the readings of the last weeks, oldest first', () =>
    coach({
      voice: does((actions) =>
        Effect.map(actions.readWeights(8), (weights) => Arr.join(Arr.map(weights, ({ kg }) => `${kg}`), ' ')),
      ),
    })(
      ...start,
      Story.given(
        Body.ref(sam),
        HealthSynced.make({
          activity: [],
          weights: [
            { at: noon - 19 * DAY_MS, kg: 76 },
            { at: noon - 400 * DAY_MS, kg: 82 },
            { at: noon - 20 * DAY_MS, kg: 75 },
          ],
        }),
      ),
      ask(one),
      ...turns('75 76'),
      Story.then(account, reserved(one)),
    ),
  );
});

describe('a gesture', () => {
  const day = today.id;
  const remove: Gesture = { _tag: 'Remove', mealId: 'm-1' };
  const keep = (gesture: Gesture, extra: { readonly attempt?: number; readonly callId?: string } = {}) =>
    Story.when(KeepCoachGesture.make({ turn: one, attempt: 1, callId: 'call-1', day, gesture, ...extra }));

  it.effect('is not made for a turn that is over, or by a run that lost it', () =>
    coach()(
      Story.given(today, ...eaten({ id: 'm-1', eatenAt: noon })),
      Story.given(turn, asked(), began(1), began(2)),
      keep(remove),
      Story.rejected(TurnClosed.make()),
      Story.when(ReserveCoachAnalysis.make({ turn: one, attempt: 1, callId: 'call-1' })),
      Story.rejected(TurnClosed.make()),
      Story.when(
        SetLever.make({
          turn: one,
          attempt: 1,
          lever: { weekOf: '2026-12-21', title: 'Tout noter', kind: 'logged', target: 0 },
        }),
      ),
      Story.rejected(TurnClosed.make()),
      Story.given(turn, said({ text: 'Oui.' })),
      keep(remove, { attempt: 2 }),
      Story.rejected(TurnClosed.make()),
    ),
  );

  it.effect('is made once, whatever is asked for again under its name', () =>
    coach()(
      Story.given(today, ...eaten({ id: 'm-1', eatenAt: noon }, { id: 'm-2', eatenAt: noon })),
      Story.given(turn, asked(), began()),
      keep(remove),
      Story.then(today, MealRemoved.make({ mealId: 'm-1', photos: [], unread: [] })),
      Story.then(turn, touched({ id: 'm-1', title: 'Rice', totalKcal: 180, action: 'removed' })),
      keep({ _tag: 'Remove', mealId: 'm-2' }),
      Story.then(today),
      Story.then(turn),
    ),
  );

  it.effect('is refused for a meal gone in the meantime', () =>
    coach()(Story.given(turn, asked(), began()), keep(remove), Story.rejected(MealNotFound.make())),
  );

  it.effect('leaves a meal alone that was changed while the model was putting it right', () => {
    const read = meal({ id: 'm-1', eatenAt: noon, foods: [rice] });
    return coach()(
      Story.given(today, MealLogged.make({ meal: { ...read, title: 'Leftovers' } })),
      Story.given(turn, asked(), began()),
      keep({
        _tag: 'Fix',
        mealId: 'm-1',
        words: 'du café',
        title: 'Café',
        mealType: 'snack',
        spread: 0,
        items: [milk],
        corrects: plateOf(read),
      }),
      Story.rejected(MealChanged.make()),
    );
  });

  it.effect('puts a meal right as it counts now, whatever was said to be left on the plate', () => {
    const half = { ...meal({ id: 'm-1', eatenAt: noon, foods: [rice] }), eatenShare: 0.5 };
    const items = linesOf({ meal: half, foods: [milk] });
    return coach()(
      Story.given(today, MealLogged.make({ meal: half })),
      Story.given(turn, asked(), began()),
      keep({ _tag: 'Fix', mealId: 'm-1', words: 'du café', title: 'Café', mealType: 'snack', spread: 0, items: [milk], corrects: plateOf(half) }),
      Story.then(
        today,
        MealCorrected.make({
          mealId: 'm-1',
          readingId: null,
          words: 'du café',
          title: 'Café',
          mealType: 'snack',
          spread: 0,
          items,
          nextLine: 2,
        }),
      ),
      Story.then(turn, touched({ id: 'm-1', title: 'Café', totalKcal: 90, action: 'fixed' })),
    );
  });
});
