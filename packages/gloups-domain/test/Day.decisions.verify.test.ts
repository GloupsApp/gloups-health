import * as Domain from '@alchemy.run/domain';
import { it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { Account } from '../src/Account/Account.aggregate.ts';
import { PlanStarted } from '../src/Account/RecordStoreEvent.command.ts';
import { AnalysisReserved } from '../src/Account/ReserveAnalysis.command.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { AskEstimate } from '../src/Day/AskEstimate.command.ts';
import { AskingEstimate } from '../src/Day/AskingEstimate.decision.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { DaySheetLive } from '../src/Day/DaySheet.view.ts';
import { EatingPlanned } from '../src/Day/EatingPlanned.decision.ts';
import { EatPlanned } from '../src/Day/EatPlanned.command.ts';
import { MoveMeal } from '../src/Day/MoveMeal.command.ts';
import { MovingMeal } from '../src/Day/MovingMeal.decision.ts';
import { runOf } from '../src/Day/Reading.ts';
import { MealType } from '../src/rules/meal.ts';
import { dishOf } from '../src/rules/planned.ts';
import { keepsTheRules } from './broken-steps.ts';
import { Days, monday, noon, sam, tuesday } from './Day.fixtures.ts';
import { heldDay, type HeldDay, historyOf, photoOf, words } from './held-day.ts';

/*
 * A search, not a proof. The prover follows at most 4,096 paths through a
 * command, and a decision on whole days has more: it answers "not decided" for
 * all three. So each is sent, for real, on random days the rules allow, and
 * what the prover would have proved is checked of what it leaves.
 */

const inMemory = Days.layer(DaySheetLive).pipe(Layer.provide(Domain.InMemory));

const meals = ['m-1', 'm-2', 'm-3'] as const;
const MealId = Schema.Literals(meals);
const Held = heldDay(meals);

const hold = Effect.fn('hold')(function* (id: typeof monday, held: HeldDay) {
  const days = yield* Day;
  yield* days.import(id, historyOf(held), { commandId: 'held' });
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

/** The days of a command, as they are. */
const lookAt = ({ from, to }: Pick<MoveMeal, 'from' | 'to'>) =>
  Effect.flatMap(Day, (days) => Effect.all({ from: days.get(from), to: days.get(to) }, { concurrency: 1 }));

it.effect.prop(
  'moving a meal keeps the rules of both days, and its own',
  onTwoDays,
  ({ held, mealId, mealType, sameDay }) =>
    Effect.gen(function* () {
      const moving = yield* MovingMeal;
      const command = MoveMeal.make({ from: monday, to: sameDay ? monday : tuesday, mealId, mealType, eatenAt: noon });
      yield* hold(monday, held[0]);
      yield* hold(tuesday, held[1]);
      yield* keepsTheRules(MovingMeal, { command, look: lookAt(command), send: moving.send });
    }).pipe(asSam),
  runs,
);

it.effect.prop(
  'eating a plan keeps the rules of both days, and its own',
  onTwoDays,
  ({ held, mealId, mealType, sameDay }) =>
    Effect.gen(function* () {
      const eating = yield* EatingPlanned;
      yield* hold(monday, held[0]);
      yield* hold(tuesday, held[1]);
      const { plans } = yield* (yield* Day).get(monday);
      const dish = Arr.findFirst(plans, (plan) => plan.mealType === mealType).pipe(
        Option.match({ onNone: () => ({ title: 'Lentils', batchId: null }), onSome: dishOf }),
      );
      const to = sameDay ? monday : tuesday;
      const command = EatPlanned.make({ from: monday, to, mealId, mealType, dish, eatenAt: noon });
      yield* keepsTheRules(EatingPlanned, { command, look: lookAt(command), send: eating.send });
    }).pipe(asSam),
  runs,
);

it.effect.prop(
  'asking for an estimate keeps the rules of the day and of the account',
  {
    held: Held,
    paid: Schema.Boolean,
    /** Who already took an analysis today. */
    reserved: Schema.Array(Schema.Literals(['r-1', 'r-2', 'r-3', 'r-4'])).check(Schema.isMaxLength(3)),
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
          ...Arr.map(Arr.dedupe(reserved), (id) =>
            AnalysisReserved.make({ runId: runOf({ day: monday, readingId: id }), on: '1970-01-01' }),
          ),
        ],
        { commandId: 'held' },
      );
      const aims = {
        Words: words,
        Photo: photoOf({ mealId, at: 1 }),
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
      const look = Effect.all({ day: days.get(monday), account: accounts.get(sam) }, { concurrency: 1 });
      yield* keepsTheRules(AskingEstimate, { command, look, send: asking.send });
    }).pipe(asSam),
  runs,
);
