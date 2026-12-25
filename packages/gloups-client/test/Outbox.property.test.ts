import type { DayState } from '@gloups/domain/Day/Day.state';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { normalizePantry } from '@gloups/domain/rules/kitchen';
import { Throttled } from '@gloups/domain/Throttle.middleware';
import { expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';
import * as TestClock from 'effect/testing/TestClock';

import type { Outbox } from '../src/Outbox.ts';
import type { Draft } from '../src/Write.ts';
import { draftOf, tags } from './drafts.ts';
import { type Held, hold, onServer, shownOver, undated } from './held.ts';
import { monday, sam, tuesday } from './fixtures.ts';
import { answers, eventually, makePhone, Server, summary, type Trouble } from './phone.ts';

/** What happens to a phone, beside what is written on it. */
const accidents = [
  'the network is up',
  'the network is away',
  'replies are lost',
  'the server breaks',
  'the server asks for calm',
  /** The sheets catch up with the server. */
  'look',
  'flush',
  'a minute',
  'a quarter',
  /** The app is killed, and starts again from what it stored. */
  'restart',
] as const;

const Step = Schema.Struct({
  what: Schema.Literals([...tags, ...accidents, ...accidents]),
  isMonday: Schema.Boolean,
  choice: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 20 })),
});
type Step = typeof Step.Type;

/** The same on one of two phones: what both can do to one thing, more often than the rest. */
const StepOfTwo = Schema.Struct({
  ...Step.fields,
  isSecond: Schema.Boolean,
  what: Schema.Literals([
    ...tags,
    ...Arr.flatten(
      Arr.replicate(
        [
          'PlanMeal',
          'EatPlanned',
          'RemovePlan',
          'AddShoppingItem',
          'RemoveShoppingItems',
          'ChangePantry',
          'DeleteWeighIn',
          'UnpinFavorite',
          'the network is away',
          'the network is up',
          'look',
        ] as const,
        6,
      ),
    ),
  ]),
});

const isAccident = (what: Step['what']): what is (typeof accidents)[number] => Arr.contains(accidents, what);

/** Writes on different meals can land in another order than they were made in. */
const sorted = <A, B>(items: readonly A[], by: (item: A) => B, order: Order.Order<B>): A[] =>
  Arr.sort(items, Order.mapInput(order, by));
const inOrder = (held: Held) => {
  const { body, monday: one, tuesday: two, ...lists } = undated(held);
  const day = ({ meals, plans, reading, fasted, hunger }: DayState) => ({
    hunger,
    meals: sorted(meals, ({ id }) => id, Order.String),
    reading: sorted(reading, ({ id }) => id, Order.String),
    plans: sorted(plans, ({ mealType }) => mealType, Order.String),
    fasted: sorted(fasted, (mealType) => mealType, Order.String),
  });
  const { activity, deleted, weighIns, ...rest } = body;
  return {
    ...lists,
    monday: day(one),
    tuesday: day(two),
    body: {
      ...rest,
      activity: sorted(activity, ({ date }) => date, Order.String),
      deleted: sorted(deleted, (at) => at, Order.Number),
      weighIns: sorted(weighIns, ({ at }) => at, Order.Number),
    },
  };
};
const sheet = <State>({ cursor, state }: { readonly cursor: number; readonly state: State | null }) => ({
  cursor,
  state: Option.fromNullishOr(state),
});
type Api = Effect.Success<typeof GloupsApi.Client>;
/** What every sheet says now. */
const lookAt = (api: Api) =>
  Effect.all(
    {
      monday: Effect.map(api.DaySheet.snapshot(monday), sheet),
      tuesday: Effect.map(api.DaySheet.snapshot(tuesday), sheet),
      body: Effect.map(api.BodySheet.snapshot(sam), sheet),
      shopping: Effect.map(api.ShoppingSheet.snapshot(sam), sheet),
      favorites: Effect.map(api.FavoriteList.snapshot(sam), sheet),
    },
    { concurrency: 1 },
  );
type Looked = Effect.Success<ReturnType<typeof lookAt>>;

/** The outbox hears what they said. */
const tell = Effect.fnUntraced(function* (outbox: Outbox['Service'], sheets: Looked) {
  yield* outbox.seen(`Day/${monday}`, sheets.monday.cursor);
  yield* outbox.seen(`Day/${tuesday}`, sheets.tuesday.cursor);
  yield* outbox.seen(`Body/${sam}`, sheets.body.cursor);
  yield* outbox.seen(`ShoppingList/${sam}`, sheets.shopping.cursor);
  yield* outbox.seen(`Favorites/${sam}`, sheets.favorites.cursor);
});

const useApp = Effect.fnUntraced(function* (steps: readonly Step[]) {
  yield* hold;
  const api = yield* GloupsApi.Client;
  const phone = yield* makePhone;
  const look = lookAt(api);
  let sheets = yield* look;
  let count = 0;
  const broken = new Set<string>();
  const troubleOf = (network: (typeof accidents)[number], id: string): Trouble => {
    if (network === 'the network is away') return 'away';
    if (network === 'replies are lost') return 'lost reply';
    if (network === 'the server asks for calm') return { fails: Throttled.make() };
    // Once for each write: five times would lose it.
    if (network !== 'the server breaks' || broken.has(id)) return null;
    broken.add(id);
    return 'defect';
  };

  const live = Effect.fnUntraced(function* (outbox: Outbox['Service'], todo: readonly Step[]) {
    const shown = Effect.map(outbox.current, ({ entries }) => shownOver({ sheets, entries }));
    const lookAgain = Effect.gen(function* () {
      sheets = yield* look;
      yield* tell(outbox, sheets);
    });

    for (const [at, { choice, isMonday, what }] of todo.entries()) {
      const before = yield* shown;
      if (!isAccident(what)) {
        const day = isMonday ? monday : tuesday;
        const state = isMonday ? before.monday : before.tuesday;
        const draft = draftOf[what]({ ...before, day, state, fresh: `n-${count}`, choice });
        if (draft !== null) yield* outbox.add(draft, `c-${count}`);
        count += 1;
        continue;
      }
      if (what === 'restart') return Arr.drop(todo, at + 1);
      if (what === 'look') yield* lookAgain;
      else if (what === 'flush') yield* outbox.flush;
      else if (what === 'a minute') yield* TestClock.adjust('1 minute');
      else if (what === 'a quarter') yield* TestClock.adjust('15 minutes');
      else phone.network.trouble = (_, id) => troubleOf(what, id);
      // Whatever the phone and the network do, what someone sees changes only by their own hand.
      const after = yield* shown;
      expect(inOrder(after)).toEqual(inOrder(before));
    }

    phone.network.trouble = () => null;
    yield* outbox.retry;
    // Nothing they were shown was refused.
    yield* answers(summary(outbox), { waiting: [], dropped: [] });
    const seen = yield* shown;
    const there = yield* onServer;
    expect(inOrder(seen)).toEqual(inOrder(there));
    return null;
  });

  let left: readonly Step[] | null = steps;
  while (left !== null) {
    const todo: readonly Step[] = left;
    left = yield* phone.run((outbox) => live(outbox, todo));
  }
});

it.effect.prop(
  'what someone sees never steps back, and is what the server holds in the end',
  { steps: Schema.Array(Step).check(Schema.isMinLength(20), Schema.isMaxLength(40)) },
  ({ steps }) => useApp(steps).pipe(Effect.scoped, Effect.provide(Server)),
  { arbitrary: { runs: 150 } },
);

/** What a phone does and what happens to it, but being killed: that is tried above. */
type Used = { readonly id: string; readonly draft: Draft };

/**
 * Two phones of one person, each with its own network and what it last saw. What
 * one refuses to the other is told, and nothing done on one is undone by a write
 * of the other that did not mean it.
 */
const useBoth = Effect.fnUntraced(function* (steps: readonly (typeof StepOfTwo.Type)[]) {
  yield* hold;
  const api = yield* GloupsApi.Client;
  const look = lookAt(api);
  const made: Used[] = [];

  const phoneOf = Effect.fnUntraced(function* (name: string) {
    const phone = yield* makePhone;
    let sheets = yield* look;
    let count = 0;
    const use = (outbox: Outbox['Service']) => {
      const shown = Effect.map(outbox.current, ({ entries }) => shownOver({ sheets, entries }));
      const lookAgain = Effect.gen(function* () {
        sheets = yield* look;
        yield* tell(outbox, sheets);
      });
      const step = Effect.fnUntraced(function* ({ choice, isMonday, what }: Step) {
        const before = yield* shown;
        if (isAccident(what)) {
          if (what === 'look') return yield* lookAgain;
          phone.network.trouble = () => (what === 'the network is away' ? 'away' : null);
          return;
        }
        const day = isMonday ? monday : tuesday;
        const state = isMonday ? before.monday : before.tuesday;
        const id = `${name}-${count}`;
        count += 1;
        const draft = draftOf[what]({ ...before, day, state, fresh: `${id}-n`, choice });
        if (draft === null) return;
        made.push({ id, draft });
        yield* outbox.add(draft, id);
      });
      const settle = Effect.gen(function* () {
        phone.network.trouble = () => null;
        yield* outbox.retry;
      });
      return { step, settle, lookAgain, shown, summary: summary(outbox) };
    };
    return { run: phone.run, use };
  });

  const [first, second] = [yield* phoneOf('a'), yield* phoneOf('b')];
  yield* first.run((one) =>
    second.run((two) =>
      Effect.gen(function* () {
        const phones = [first.use(one), second.use(two)] as const;
        for (const step of steps) yield* phones[step.isSecond ? 1 : 0].step(step);
        for (const { settle } of phones) yield* settle;

        const there = yield* onServer;
        const refused: string[] = [];
        for (const { lookAgain, shown, summary: told } of phones) {
          // A sheet follows what the other phone wrote a moment later.
          yield* eventually(lookAgain.pipe(Effect.andThen(shown), Effect.map(inOrder)), inOrder(there));
          const { dropped, waiting } = yield* told;
          expect(waiting).toEqual([]);
          refused.push(...Arr.map(dropped, ([id]) => String(id)));
        }
        keptByBoth({ there, taken: Arr.filter(made, ({ id }) => !Arr.contains(refused, id)) });
      }),
    ),
  );
});

/** What the server took is there, unless a write that named it took it away. */
function keptByBoth({ taken, there }: { readonly there: Held; readonly taken: readonly Used[] }) {
  const writes = Arr.map(taken, ({ draft }) => draft.write);
  const removed = Arr.flatMap(writes, (write) => (write._tag === 'RemoveShoppingItems' ? write.itemIds : []));
  const added = Arr.flatMap(writes, (write) => (write._tag === 'AddShoppingItem' ? [write.itemId] : []));
  const lines = Arr.map(there.shopping.items, ({ id }) => id);
  expect(Arr.difference(added, [...removed, ...lines])).toEqual([]);

  const words = (of: 'add' | 'remove') =>
    normalizePantry(Arr.flatMap(writes, (write) => (write._tag === 'ChangePantry' ? write[of] : [])));
  expect(Arr.difference(words('add'), [...words('remove'), ...there.shopping.pantry])).toEqual([]);

  // A plan is marked eaten by the meal someone had of that very dish.
  const eaten = Arr.flatMap(taken, ({ draft }) =>
    'plan' in draft ? [[draft.write.mealId, draft.plan.title] as const] : [],
  );
  for (const { doneMealId, title } of [...there.monday.plans, ...there.tuesday.plans]) {
    if (doneMealId !== null) expect(eaten).toContainEqual([doneMealId, title]);
  }
}

it.effect.prop(
  'two phones end with what the server holds, and neither undoes the other',
  { steps: Schema.Array(StepOfTwo).check(Schema.isMinLength(20), Schema.isMaxLength(40)) },
  ({ steps }) => useBoth(steps).pipe(Effect.scoped, Effect.provide(Server)),
  { arbitrary: { runs: 150 } },
);
