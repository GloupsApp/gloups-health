import * as InMemory from '@alchemy.run/domain/InMemory';
import { describe, expect, it } from '@effect/vitest';
import { RuntimeContext } from 'alchemy/RuntimeContext';
import * as Arr from 'effect/Array';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { Account } from '../src/Account/Account.aggregate.ts';
import type { WeekMeal } from '../src/Ai/MealIdea.ts';
import type { BatchBrief, WeekBrief } from '../src/Ai/PlanWriter.ts';
import type { Written } from '../src/Ai/Written.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { SaveProfile } from '../src/Body/SaveProfile.command.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { AskKitchen } from '../src/Kitchen/AskKitchen.command.ts';
import { AskingKitchen } from '../src/Kitchen/AskingKitchen.decision.ts';
import { CancelRun } from '../src/Kitchen/CancelRun.command.ts';
import { Cooking } from '../src/Kitchen/Cooking.aggregate.ts';
import { KitchenRun } from '../src/Kitchen/KitchenRun.aggregate.ts';
import { KitchenRunId } from '../src/Kitchen/KitchenRun.id.ts';
import { RestartRun } from '../src/Kitchen/RestartRun.command.ts';
import { ShoppingList } from '../src/Kitchen/ShoppingList.aggregate.ts';
import { WritingKitchen, WritingKitchenLive } from '../src/Kitchen/WritingKitchen.policy.ts';
import type { BatchPlan, BatchRecipe } from '../src/rules/batch.ts';
import { sam } from './Day.fixtures.ts';
import { besides, dishes, KitchenModel, now, profile, request, weekMeal, writer } from './Kitchen.fixtures.ts';

/*
 * What a story cannot show: a story waits for its policies, so a model that
 * says nothing would hold it for ever. Here time passes, and a run that dies is
 * delivered again, as the platform does it.
 */

/** Holds back the meals the policy puts on their days, until a test lets them go. */
const slowDays = (placing: Effect.Effect<void>) =>
  Layer.effect(
    Day,
    Day.pipe(
      Effect.map((days) => ({
        ...days,
        send: (command, options) => {
          const sent = days.send(command, options);
          return command._tag === 'PlanMeal' ? Effect.andThen(placing, sent) : sent;
        },
      })),
    ),
  );

/** The policy, given what it was given again each time it dies. */
const deliveredAgain = (placing: Effect.Effect<void>) =>
  Layer.effect(
    WritingKitchen,
    WritingKitchen.pipe(
      Effect.map((handle) => (trigger: Parameters<typeof handle>[0]) =>
        handle(trigger).pipe(Effect.catchDefect(Effect.fail), Effect.retry({ times: 5 }), Effect.orDie),
      ),
    ),
  ).pipe(Layer.provide(WritingKitchenLive.pipe(Layer.provide(slowDays(placing)))));

type Answer<Piece, Whole> = Stream.Stream<Written<Piece, Whole>>;
interface Script {
  /** What the model answers, call after call. */
  readonly weeks?: readonly Answer<WeekMeal, readonly WeekMeal[]>[];
  readonly batches?: readonly Answer<BatchRecipe, BatchPlan>[];
  readonly placing?: Effect.Effect<void>;
}

const asSam = Effect.provideService(CurrentPerson, { personId: sam });

/** Runs this on the test's clock, on Monday morning, with a model that answers this way. */
const cooking = <A, E>(
  { batches = [], placing = Effect.void, weeks = [] }: Script,
  test: (calls: {
    readonly briefs: (WeekBrief | BatchBrief)[];
    hungUp: number;
  }) => Effect.Effect<A, E, Layer.Success<ReturnType<typeof KitchenModel.layer>>>,
) => {
  const calls = { briefs: Arr.empty<WeekBrief | BatchBrief>(), hungUp: 0 };
  const next =
    <Piece, Whole>(answers: readonly Answer<Piece, Whole>[]) =>
    (brief: WeekBrief | BatchBrief) =>
      Stream.suspend(() => {
        const answer = answers[calls.briefs.length] ?? Stream.die('nobody scripted another answer');
        calls.briefs.push(brief);
        return answer;
      }).pipe(
        Stream.onExit((exit) =>
          Effect.sync(() => {
            if (Exit.hasInterrupts(exit)) calls.hungUp += 1;
          }),
        ),
      );
  const platform = Layer.unwrap(
    Effect.clockWith((clock) => Effect.sync(() => InMemory.make({ now: () => clock.currentTimeMillisUnsafe() }).layer)),
  );
  const layer = KitchenModel.layer(Layer.merge(besides, deliveredAgain(placing))).pipe(
    Layer.provide([writer({ week: next(weeks), batch: next(batches) }), platform]),
    Layer.merge(RuntimeContext.phantom),
  );
  const known = Effect.flatMap(Body, (bodies) => bodies.send(SaveProfile.make({ person: sam, profile: { ...profile, skippedMoments: [] } }))).pipe(asSam);
  return TestClock.setTime(now).pipe(Effect.andThen(known), Effect.andThen(test(calls)), Effect.provide(layer));
};

const run = KitchenRunId.make('sam.r-1');
const tuesday = '2026-12-22';
const week = {
  _tag: 'Week',
  slots: [
    { date: tuesday, mealType: 'lunch' },
    { date: tuesday, mealType: 'dinner' },
  ],
} as const;
const session = { _tag: 'Batch', ...request } as const;
const ask = (wish: typeof week | typeof session) =>
  Effect.flatMap(AskingKitchen, (asking) => asking.send(AskKitchen.make({ run, wish, language: 'en' }))).pipe(asSam);

/** What there is once everything asked for so far has been done. */
const shown = Effect.gen(function* () {
  yield* Effect.repeat(Effect.yieldNow, { times: 1000 });
  const { attempt, failure, parts, status } = yield* (yield* KitchenRun).get(run);
  const { questions } = yield* (yield* Account).get(sam);
  const { plans } = yield* (yield* Day).get(dayOf(sam, tuesday));
  const { items } = yield* (yield* ShoppingList).get(sam);
  const { draft } = yield* (yield* Cooking).get(sam);
  return {
    run: { attempt, failure, status },
    parts: Arr.map(parts, (part) => {
      if (part._tag === 'Dish') return part.recipe.title;
      return part._tag === 'Meal' ? part.plan.title : part.idea.title;
    }),
    held: questions.ids.length,
    plans: Arr.map(plans, ({ title }) => title),
    toBuy: Arr.map(items, ({ name }) => name),
    draft: draft === null ? null : Arr.map(draft.recipes, ({ title }) => title),
  };
});
const shows = (expected: object) => Effect.map(shown, (all) => expect(all).toMatchObject(expected));

const part = <Piece>(piece: Piece) => ({ _tag: 'Part', part: piece }) as const;
const done = <Whole>(value: Whole) => ({ _tag: 'Done', value, model: 'a-model' }) as const;
const dies = Stream.die(new Error('the host went away'));
/** The first moment asked for is the lunch, until it is filled. */
const chicken = weekMeal({ slot: 0, title: 'Chicken' });
const salmon = weekMeal({ slot: 0, title: 'Salmon' });
const [chili, roast] = dishes.recipes;

describe('a run that dies', () => {
  it.effect('goes on with a week where it stopped, and keeps the meals already there', () => {
    const answers = [Stream.concat(Stream.succeed(part(chicken)), dies), Stream.make(part(salmon), done([salmon]))];
    return cooking({ weeks: answers }, ({ briefs }) =>
      Effect.gen(function* () {
        yield* ask(week);
        yield* shows({
          run: { attempt: 2, failure: null, status: 'done' },
          parts: ['Chicken', 'Salmon'],
          held: 1,
          plans: ['Chicken', 'Salmon'],
          toBuy: ['Chicken filets', 'Salmon filets'],
        });
        expect(Arr.map(briefs, (brief) => ('slots' in brief ? brief.slots.length : null))).toEqual([2, 1]);
      }),
    );
  });

  it.effect('writes a session again from its first dish, and proposes it once', () => {
    const answers = [
      Stream.concat(Stream.succeed(part(roast!)), dies),
      Stream.make(part(chili!), part(roast!), done(dishes)),
    ];
    return cooking({ batches: answers }, ({ briefs }) =>
      Effect.gen(function* () {
        yield* ask(session);
        const titles = Arr.map(dishes.recipes, ({ title }) => title);
        yield* shows({ run: { attempt: 2, status: 'done' }, parts: titles, held: 1, draft: titles });
        expect(briefs).toHaveLength(2);
      }),
    );
  });

  it.effect('asks the model twice at most, then gives the question back', () =>
    cooking({ batches: [dies, dies, Stream.succeed(done(dishes))] }, ({ briefs }) =>
      Effect.gen(function* () {
        yield* ask(session);
        yield* shows({ run: { failure: 'ai_failed', status: 'failed' }, held: 0, draft: null });
        expect(briefs).toHaveLength(2);
      }),
    ),
  );

  it.effect('does not make anyone wait longer', () => {
    const late = Effect.sleep('200 seconds').pipe(Effect.as(dies), Stream.unwrap);
    return cooking({ batches: [late, Stream.never] }, (calls) =>
      Effect.gen(function* () {
        yield* ask(session);
        yield* shown;
        yield* TestClock.adjust('200 seconds');
        yield* shows({ run: { attempt: 2, status: 'writing' }, held: 1 });
        yield* TestClock.adjust('99 seconds');
        yield* shows({ run: { status: 'writing' } });
        yield* TestClock.adjust('1 second');
        yield* shows({ run: { failure: 'ai_overloaded', status: 'failed' }, held: 0 });
        yield* TestClock.adjust('1 second');
        yield* shown;
        expect(calls.hungUp).toBe(1);
        // The deadline is over for good: the second attempt set none of its own.
        yield* TestClock.adjust('1 hour');
        yield* shows({ run: { failure: 'ai_overloaded', status: 'failed' }, held: 0 });
      }),
    );
  });
});

describe('a run nobody waits for', () => {
  it.effect('hangs up on the model once a later attempt has taken over', () =>
    cooking({ batches: [Stream.never] }, (calls) =>
      Effect.gen(function* () {
        const runs = yield* KitchenRun;
        yield* ask(session);
        yield* shown;
        yield* runs.send(RestartRun.make({ run, attempt: 2 }));
        yield* TestClock.adjust('1 second');
        yield* shows({ run: { attempt: 2, status: 'writing' }, held: 1 });
        expect(calls.hungUp).toBe(1);
      }),
    ),
  );

  it.effect('still puts on its day a meal it had said was planned', () =>
    Effect.gen(function* () {
      const gate = yield* Deferred.make<void>();
      const answer = Stream.concat(Stream.succeed(part(chicken)), Stream.never);
      yield* cooking({ weeks: [answer], placing: Deferred.await(gate) }, (calls) =>
        Effect.gen(function* () {
          const runs = yield* KitchenRun;
          yield* ask(week);
          yield* shows({ parts: ['Chicken'], plans: [], toBuy: [] });
          yield* runs.send(CancelRun.make({ run })).pipe(asSam);
          yield* TestClock.adjust('2 seconds');
          yield* shows({ run: { status: 'cancelled' }, plans: [] });
          yield* Deferred.succeed(gate, undefined);
          yield* shows({ plans: ['Chicken'], toBuy: ['Chicken filets'], held: 1 });
          expect(calls).toMatchObject({ briefs: [{}], hungUp: 1 });
        }),
      );
    }),
  );
});
