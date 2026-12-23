import * as Domain from '@alchemy.run/domain';
import type * as Aggregate from '@alchemy.run/domain/Aggregate';
import type * as Decision from '@alchemy.run/domain/Decision';
import { expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Rec from 'effect/Record';
import * as Schema from 'effect/Schema';

import { Account } from '../src/Account/Account.aggregate.ts';
import { AccountState } from '../src/Account/Account.state.ts';
import { PlanStarted } from '../src/Account/RecordStoreEvent.command.ts';
import { AnalysisReserved } from '../src/Account/ReserveAnalysis.command.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { AskEstimate, EstimateAsked } from '../src/Day/AskEstimate.command.ts';
import { AskingEstimate } from '../src/Day/AskingEstimate.decision.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { DayState } from '../src/Day/Day.state.ts';
import { DaySheetLive } from '../src/Day/DaySheet.view.ts';
import { EatingPlanned } from '../src/Day/EatingPlanned.decision.ts';
import { EatPlanned, PlanEaten } from '../src/Day/EatPlanned.command.ts';
import { EstimateFailed } from '../src/Day/FailEstimate.command.ts';
import { MealLogged } from '../src/Day/LogMeal.command.ts';
import { newMeal } from '../src/Day/Meal.ts';
import { MoveMeal } from '../src/Day/MoveMeal.command.ts';
import { MovingMeal } from '../src/Day/MovingMeal.decision.ts';
import { MealPlanned } from '../src/Day/PlanMeal.command.ts';
import type { Aim } from '../src/Day/Reading.ts';
import { FoodSpotted } from '../src/Day/SpotFood.command.ts';
import { MealType } from '../src/rules/meal.ts';
import { planOf } from '../src/rules/planned.ts';
import { chicken, Days, lunch, monday, noon, rice, sam, tuesday } from './Day.fixtures.ts';

/*
 * A search, not a proof. The prover follows at most 4,096 paths through a
 * command, and a decision on whole days has more: it answers "not decided" for
 * all three. So each is sent, for real, on random days the rules allow, and
 * what the prover would have proved is checked of what it leaves.
 */

const inMemory = Days.layer(DaySheetLive).pipe(Layer.provide(Domain.InMemory));

/** Few enough names for what is held and what is sent to meet. */
const MealId = Schema.Literals(['m-1', 'm-2', 'm-3']);
const ReadingId = Schema.Literals(['r-1', 'r-2', 'r-3']);
const upToThree = Schema.isMaxLength(3);

/** What a day holds before the command. */
const Held = Schema.Struct({
  meals: Schema.Array(MealId).check(upToThree),
  readings: Schema.Array(
    Schema.Struct({
      id: ReadingId,
      mealId: MealId,
      fromPhoto: Schema.Boolean,
      spotted: Schema.Boolean,
      failed: Schema.Boolean,
    }),
  ).check(upToThree),
  plans: Schema.Array(Schema.Struct({ mealType: MealType, eatenAs: Schema.NullOr(MealId) })).check(upToThree),
});
type Held = typeof Held.Type;

const words = { _tag: 'NewMeal', evidence: { _tag: 'Words', text: 'rice', spoken: false } } as const;
const photoOf = (mealId: string, at: number): Aim => ({
  _tag: 'NewMeal',
  evidence: { _tag: 'Photo', key: `sam/${mealId}/${at}.jpg`, note: null, depth: null },
});

type DayEvent = Aggregate.EventOf<typeof Day>;

/** A plate being read, of a meal that is there or not. */
function readingOf({ failed, fromPhoto, id: readingId, mealId, spotted }: Held['readings'][number], isThere: boolean) {
  const aim = fromPhoto ? photoOf(mealId, 0) : words;
  const events: DayEvent[] = [
    EstimateAsked.make({
      readingId,
      mealId,
      aim: isThere ? { _tag: 'MoreFoods', text: 'a flan' } : aim,
      eatenAt: noon,
      language: 'en',
    }),
  ];
  if (spotted) events.push(FoodSpotted.make({ readingId, food: rice }));
  if (failed) events.push(EstimateFailed.make({ readingId, reason: 'no_food' }));
  return events;
}

/** How the day came to hold it. */
function historyOf({ meals, plans, readings }: Held): DayEvent[] {
  const once = Arr.dedupeWith(readings, (one, two) => one.id === two.id);
  return [
    ...Arr.map(meals, (id) => MealLogged.make({ meal: newMeal({ ...lunch, id, foods: [rice, chicken] }) })),
    ...Arr.flatMap(once, (reading) => readingOf(reading, Arr.contains(meals, reading.mealId))),
    ...Arr.flatMap(plans, ({ eatenAs, mealType }) => [
      MealPlanned.make({ plan: { ...planOf({ title: 'Lentils', totalKcal: 500 }), mealType } }),
      ...(eatenAs === null ? [] : [PlanEaten.make({ mealType, mealId: eatenAs })]),
    ]),
  ];
}

/** Each rule of a day it breaks, by name, its schema first. */
const brokenBy = (day: DayState) => [
  ...(Schema.is(DayState)(day) ? [] : ['the state stays in its schema']),
  ...Rec.keys(Rec.filter(Day.definition.invariants ?? {}, (holds) => !holds(day))),
];

/** The same for what a decision must keep in one step. */
const brokenStep = (
  { definition }: Decision.Any,
  step: { readonly before: unknown; readonly after: unknown; readonly command: unknown; readonly events: unknown },
) => Rec.keys(Rec.filter(definition.transitions ?? {}, (holds) => holds(step) !== true));

const hold = Effect.fn('hold')(function* (id: typeof monday, held: Held) {
  const days = yield* Day;
  yield* days.import(id, historyOf(held), { commandId: 'held' });
  // The search starts from days the rules allow, as a proof does.
  const day = yield* days.get(id);
  expect(brokenBy(day)).toEqual([]);
});

const asSam = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(Effect.provideService(CurrentPerson, { personId: sam }), Effect.provide(inMemory));

const runs = { arbitrary: { runs: 3_000 } };

/** Two days, and a command on one of them, or on both. */
const onTwoDays = {
  held: Schema.Tuple([Held, Held]),
  sameDay: Schema.Boolean,
  mealId: MealId,
  mealType: MealType,
};

/** Both days as `from` and `to`, before a decision and after. */
const stepBetween = Effect.fn('stepBetween')(function* <Command extends MoveMeal | EatPlanned, E, R>(
  decision: Decision.Any,
  command: Command,
  held: readonly [Held, Held],
  send: (command: Command) => Effect.Effect<{ readonly events: readonly unknown[] }, E, R>,
) {
  const days = yield* Day;
  yield* hold(monday, held[0]);
  yield* hold(tuesday, held[1]);
  const both = Effect.all({ from: days.get(command.from), to: days.get(command.to) }, { concurrency: 1 });
  const before = yield* both;
  // A refusal records nothing.
  const { events } = yield* send(command).pipe(Effect.orElseSucceed(() => ({ events: [] })));
  const after = yield* both;
  if (events.length === 0) expect(after).toEqual(before);
  expect([...brokenBy(after.from), ...brokenBy(after.to)]).toEqual([]);
  expect(brokenStep(decision, { before, after, command, events })).toEqual([]);
});

it.effect.prop(
  'moving a meal keeps the rules of both days, and its own',
  onTwoDays,
  ({ held, mealId, mealType, sameDay }) =>
    Effect.gen(function* () {
      const moving = yield* MovingMeal;
      const command = MoveMeal.make({ from: monday, to: sameDay ? monday : tuesday, mealId, mealType, eatenAt: noon });
      yield* stepBetween(MovingMeal, command, held, moving.send);
    }).pipe(asSam),
  runs,
);

it.effect.prop(
  'eating a plan keeps the rules of both days, and its own',
  onTwoDays,
  ({ held, mealId, mealType, sameDay }) =>
    Effect.gen(function* () {
      const eating = yield* EatingPlanned;
      const command = EatPlanned.make({ from: monday, to: sameDay ? monday : tuesday, mealId, mealType, eatenAt: noon });
      yield* stepBetween(EatingPlanned, command, held, eating.send);
    }).pipe(asSam),
  runs,
);

it.effect.prop(
  'asking for an estimate keeps the rules of the day and of the account',
  {
    held: Held,
    paid: Schema.Boolean,
    /** Who already took an analysis today. */
    reserved: Schema.Array(Schema.Literals(['r-1', 'r-2', 'r-3', 'r-4'])).check(upToThree),
    readingId: Schema.Literals(['r-1', 'r-2', 'r-3', 'r-4']),
    mealId: MealId,
    aim: Schema.Literals(['Words', 'Photo', 'MoreFoods', 'Correction']),
  },
  ({ aim, held, mealId, paid, readingId, reserved }) =>
    Effect.gen(function* () {
      const accounts = yield* Account;
      const days = yield* Day;
      const asking = yield* AskingEstimate;
      yield* hold(monday, held);
      yield* accounts.import(
        sam,
        [
          ...(paid ? [PlanStarted.make({ product: 'a-plan', paidUntil: null, saidAt: 0 })] : []),
          // The test clock starts then.
          ...Arr.map(Arr.dedupe(reserved), (runId) => AnalysisReserved.make({ runId, on: '1970-01-01' })),
        ],
        { commandId: 'held' },
      );
      const both = Effect.all({ day: days.get(monday), account: accounts.get(sam) }, { concurrency: 1 });
      const before = yield* both;
      const aims = {
        Words: words,
        Photo: photoOf(mealId, 1),
        MoreFoods: { _tag: 'MoreFoods', text: 'a flan' },
        Correction: { _tag: 'Correction', text: 'a flan' },
      } as const;
      const command = AskEstimate.make({
        day: monday,
        readingId,
        mealId,
        aim: aims[aim],
        eatenAt: noon,
        language: 'en',
      });
      const { events } = yield* asking.send(command).pipe(Effect.orElseSucceed(() => ({ events: [] })));
      const after = yield* both;
      if (events.length === 0) expect(after).toEqual(before);
      expect(brokenBy(after.day)).toEqual([]);
      expect(Schema.is(AccountState)(after.account)).toBe(true);
    }).pipe(asSam),
  runs,
);
