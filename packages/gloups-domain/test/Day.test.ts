import * as Domain from '@alchemy.run/domain';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Rec from 'effect/Record';
import * as Schema from 'effect/Schema';

import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { AddFoods } from '../src/Day/AddFoods.command.ts';
import { AskEstimate } from '../src/Day/AskEstimate.command.ts';
import { AskingEstimate } from '../src/Day/AskingEstimate.decision.ts';
import { ConfirmCooking } from '../src/Day/ConfirmCooking.command.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { dateOf, dayOf, isDayId } from '../src/Day/Day.id.ts';
import * as rules from '../src/Day/Day.rules.ts';
import { DayState } from '../src/Day/Day.state.ts';
import { DaySheetLive } from '../src/Day/DaySheet.view.ts';
import { DismissReading } from '../src/Day/DismissReading.command.ts';
import { EatingPlanned } from '../src/Day/EatingPlanned.decision.ts';
import { EatPlanned } from '../src/Day/EatPlanned.command.ts';
import { FailEstimate } from '../src/Day/FailEstimate.command.ts';
import { LogMeal } from '../src/Day/LogMeal.command.ts';
import { MoveMeal } from '../src/Day/MoveMeal.command.ts';
import { MovingMeal } from '../src/Day/MovingMeal.decision.ts';
import { PlanMeal } from '../src/Day/PlanMeal.command.ts';
import { RecordEstimate } from '../src/Day/RecordEstimate.command.ts';
import { RemoveMeal } from '../src/Day/RemoveMeal.command.ts';
import { RemoveMealItem } from '../src/Day/RemoveMealItem.command.ts';
import { RestartReading } from '../src/Day/RestartReading.command.ts';
import { SetEatenShare } from '../src/Day/SetEatenShare.command.ts';
import { SplitMeal } from '../src/Day/SplitMeal.command.ts';
import { SwapMealItem } from '../src/Day/SwapMealItem.command.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { PersonId } from '../src/Person.id.ts';
import { daySummary } from '../src/rules/day.ts';
import { planOf } from '../src/rules/planned.ts';
import { Session } from '../src/Session.middleware.ts';
import { Throttle } from '../src/Throttle.middleware.ts';
import { chicken, Days, food, lunch, monday, noon, other, rice, sam, tuesday } from './Day.fixtures.ts';

const inMemory = Days.layer(DaySheetLive).pipe(Layer.provide(Domain.InMemory));
const { doneMealId: _made, ...lentils } = planOf({ title: 'Lentils', totalKcal: 500 });

describe('a day id', () => {
  it('names a person and a day that exists', () => {
    expect(monday).toBe('sam.2026-12-21');
    expect(dayOf('2026-12-21')(sam)).toBe(monday);
    expect(dateOf(monday)).toBe('2026-12-21');
    expect(Arr.filter(['sam.2026-02-30', '.2026-12-21', 'sam', 'sam.', 'sam.x.2026-12-21'], isDayId)).toEqual([]);
    expect(isDayId(monday)).toBe(true);
  });
});

describe('the days as clients reach them', () => {
  class DaysApi extends Domain.Api('DaysApi', {
    model: Days,
    commands: ['LogMeal', 'AskEstimate'],
    views: ['DaySheet'],
  }) {}

  const signedIn = (person: string) =>
    DaysApi.clientInProcess.pipe(
      Effect.provide(
        Layer.merge(
          Layer.succeed(Session, Effect.provideService(CurrentPerson, { personId: PersonId.make(person) })),
          Layer.succeed(Throttle, (effect) => effect),
        ),
      ),
    );

  it.live('show their owner the day as the summary reads it, and nobody else', () =>
    Effect.gen(function* () {
      const asSam = yield* signedIn('sam');
      const { title, eatenAt, mealType } = lunch;
      const { stream, version } = yield* asSam.LogMeal({
        day: monday,
        mealId: 'm-1',
        eatenAt,
        mealType,
        source: 'manual',
        title,
        spread: 0,
        photos: [],
        items: [rice, chicken],
      });
      const sheet = yield* asSam.DaySheet.get(monday, { atLeast: { stream, version } });
      const body = {
        startedAt: noon,
        profile: null,
        weighIns: [],
        activity: [],
        adjustKcal: 0,
        reviewAfter: null,
        reviews: [],
      };
      if (sheet === null) return expect.unreachable('the meal is there');
      expect(daySummary({ date: dateOf(monday), day: sheet, body, now: noon })).toMatchObject({
        consumedKcal: 310,
        pendingCount: 0,
        meals: [{ id: 'm-1', totalKcal: 310 }],
      });

      const asAlex = yield* signedIn('alex');
      const refused = yield* asAlex.DaySheet.get(monday).pipe(Effect.flip);
      expect(refused).toEqual(NotYours.make());
    }).pipe(Effect.scoped, Effect.provide(inMemory)),
  );
});

/** One thing done to a day, on meals, foods and readings few enough to meet each other. */
const Step = Schema.Struct({
  does: Schema.Literals([
    'log',
    'remove',
    'add',
    'swap',
    'removeItem',
    'split',
    'share',
    'cook',
    'move',
    'plan',
    'eat',
    'ask',
    'askMore',
    'begin',
    'answer',
    'fail',
    'dismiss',
  ]),
  onTuesday: Schema.Boolean,
  meal: Schema.Literals(['m-1', 'm-2']),
  /** The other meal it involves, and the reading it is about. */
  second: Schema.Literals(['m-1', 'm-2']),
  line: Schema.Literals([0, 1, 2, 3]),
});
type Step = typeof Step.Type;

const nectarine = food({ name: 'Apple', kcal: 95, hidden: true, alternatives: [other({ name: 'Nectarine', kcal: 63 })] });

function commandOf({ does, line, meal: mealId, onTuesday, second }: Step) {
  const [day, elsewhere] = onTuesday ? [tuesday, monday] : [monday, tuesday];
  const itemId = `${mealId}.${line}`;
  const readingId = `r-${second}`;
  const run = { day, readingId, attempt: 1 };
  const asked = { day, readingId, mealId, eatenAt: noon, language: 'en' } as const;
  const moment = line > 1 ? 'dinner' : 'lunch';
  return {
    log: LogMeal.make({
      day,
      mealId,
      eatenAt: noon,
      mealType: 'lunch',
      source: 'manual',
      title: 'Lunch',
      spread: 0,
      photos: [],
      items: [rice, nectarine],
    }),
    remove: RemoveMeal.make({ day, mealId }),
    add: AddFoods.make({ day, mealId, items: [chicken] }),
    swap: SwapMealItem.make({ day, mealId, itemId, name: 'Nectarine' }),
    removeItem: RemoveMealItem.make({ day, mealId, itemId }),
    split: SplitMeal.make({ day, mealId, itemIds: [itemId], newMealId: second }),
    share: SetEatenShare.make({ day, mealId, share: line > 1 ? 'halfLeft' : 'all' }),
    cook: ConfirmCooking.make({ day, mealId, fat: false }),
    move: MoveMeal.make({ from: day, to: line === 0 ? day : elsewhere, mealId, eatenAt: noon, mealType: moment }),
    plan: PlanMeal.make({ day, mealType: moment, plan: lentils }),
    eat: EatPlanned.make({ from: day, to: line % 2 === 0 ? day : elsewhere, mealType: moment, mealId, eatenAt: noon }),
    ask: AskEstimate.make({
      ...asked,
      aim: { _tag: 'NewMeal', evidence: { _tag: 'Photo', key: `sam/${mealId}/${line}.jpg`, note: null, depth: null } },
    }),
    askMore: AskEstimate.make({ ...asked, aim: { _tag: line > 1 ? 'MoreFoods' : 'Correction', text: 'a flan' } }),
    begin: RestartReading.make(run),
    answer: RecordEstimate.make({
      ...run,
      title: 'Read',
      mealType: 'lunch',
      eatenAt: noon,
      spread: 0.1,
      scale: null,
      model: 'a-model',
      items: [rice],
    }),
    fail: FailEstimate.make({ ...run, reason: 'no_food' }),
    dismiss: DismissReading.make({ day, readingId }),
  }[does];
}

/** Each rule of a day it breaks, by name. */
const brokenBy = (day: DayState) => Rec.keys(Rec.filter(rules, (holds) => !holds(day)));

const send = Effect.fn('send')(function* (command: ReturnType<typeof commandOf>) {
  switch (command._tag) {
    case 'MoveMeal':
      return yield* (yield* MovingMeal).send(command);
    case 'EatPlanned':
      return yield* (yield* EatingPlanned).send(command);
    case 'AskEstimate':
      return yield* (yield* AskingEstimate).send(command);
    default: {
      const days = yield* Day;
      const context = Context.make(CurrentPerson, { personId: sam });
      const before = yield* days.get(command.day);
      const predicted = Day.predict(before, command, { now: yield* DateTime.now, context });
      yield* days.send(command);
      // The phone, which runs the same rules, foresaw the same day.
      const after = yield* days.get(command.day);
      expect(predicted).toMatchObject({ _tag: 'Accepted', state: after });
      return undefined;
    }
  }
});

it.effect.prop(
  'whatever is sent to two days, alone or together, no rule breaks and no line is there twice',
  { steps: Schema.Array(Step).check(Schema.isMaxLength(25)) },
  ({ steps }) =>
    Effect.gen(function* () {
      const days = yield* Day;
      for (const step of steps) {
        // A refusal leaves both days as they were.
        yield* send(commandOf(step)).pipe(Effect.catch(() => Effect.void));
        const states = [yield* days.get(monday), yield* days.get(tuesday)];
        expect(Arr.flatMap(states, brokenBy)).toEqual([]);
        for (const state of states) {
          const { meals } = state;
          // What is kept can be read back.
          expect(Schema.is(DayState)(state)).toBe(true);
          const lines = Arr.flatMap(meals, ({ items }) => Arr.map(items, ({ id }) => id));
          expect(lines).toEqual(Arr.dedupe(lines));
        }
      }
    }).pipe(Effect.provideService(CurrentPerson, { personId: sam }), Effect.provide(inMemory)),
  { arbitrary: { runs: 300 } },
);
