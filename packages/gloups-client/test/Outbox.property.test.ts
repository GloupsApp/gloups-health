import type { DayState } from '@gloups/domain/Day/Day.state';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { Throttled } from '@gloups/domain/Throttle.middleware';
import { expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';
import * as TestClock from 'effect/testing/TestClock';

import type { Outbox } from '../src/Outbox.ts';
import { shownBody, shownDay } from '../src/overlay.ts';
import { draftOf, tags } from './drafts.ts';
import { type Held, hold, onServer } from './held.ts';
import { monday, sam, tuesday } from './fixtures.ts';
import { answers, makePhone, Server, summary, type Trouble } from './phone.ts';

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

const isAccident = (what: Step['what']): what is (typeof accidents)[number] => Arr.contains(accidents, what);

/** Writes on different meals can land in another order than they were made in. */
const sorted = <A, B>(items: readonly A[], by: (item: A) => B, order: Order.Order<B>): A[] =>
  Arr.sort(items, Order.mapInput(order, by));
const inOrder = ({ body, monday: one, tuesday: two }: Held) => {
  const day = ({ meals, plans, reading, fasted, hunger }: DayState) => ({
    hunger,
    meals: sorted(meals, ({ id }) => id, Order.String),
    reading: sorted(reading, ({ id }) => id, Order.String),
    plans: sorted(plans, ({ mealType }) => mealType, Order.String),
    fasted: sorted(fasted, (mealType) => mealType, Order.String),
  });
  const { activity, deleted, weighIns, ...rest } = body;
  return {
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
const useApp = Effect.fnUntraced(function* (steps: readonly Step[]) {
  yield* hold;
  const api = yield* GloupsApi.Client;
  const phone = yield* makePhone;

  const look = Effect.gen(function* () {
    const sheet = <State>({ cursor, state }: { readonly cursor: number; readonly state: State | null }) =>
      Option.some({ cursor, state: Option.fromNullishOr(state) });
    const one = yield* api.DaySheet.snapshot(monday);
    const two = yield* api.DaySheet.snapshot(tuesday);
    const body = yield* api.BodySheet.snapshot(sam);
    return { monday: sheet(one), tuesday: sheet(two), body: sheet(body) };
  });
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
    const shown = Effect.map(outbox.current, ({ entries }): Held => ({
      monday: shownDay({ day: monday, sheet: sheets.monday, entries }),
      tuesday: shownDay({ day: tuesday, sheet: sheets.tuesday, entries }),
      body: shownBody({ person: sam, sheet: sheets.body, entries }),
    }));
    const lookAgain = Effect.gen(function* () {
      sheets = yield* look;
      const cursors = Option.all(sheets);
      if (Option.isNone(cursors)) return;
      yield* outbox.seen(`Day/${monday}`, cursors.value.monday.cursor);
      yield* outbox.seen(`Day/${tuesday}`, cursors.value.tuesday.cursor);
      yield* outbox.seen(`Body/${sam}`, cursors.value.body.cursor);
    });

    for (const [at, { choice, isMonday, what }] of todo.entries()) {
      const before = yield* shown;
      if (!isAccident(what)) {
        const day = isMonday ? monday : tuesday;
        const state = isMonday ? before.monday : before.tuesday;
        const draft = draftOf[what]({ day, state, body: before.body, fresh: `n-${count}`, choice });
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
