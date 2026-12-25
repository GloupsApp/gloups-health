import { CurrentPerson } from '@gloups/domain/CurrentPerson.context';
import { Day } from '@gloups/domain/Day/Day.aggregate';
import { dayOf } from '@gloups/domain/Day/Day.id';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { AddShoppingItem } from '@gloups/domain/Kitchen/AddShoppingItem.command';
import { BatchConfirmed } from '@gloups/domain/Kitchen/ConfirmBatch.command';
import { Cooking } from '@gloups/domain/Kitchen/Cooking.aggregate';
import type { CookingSession } from '@gloups/domain/Kitchen/CookingSession';
import { PinFavorite } from '@gloups/domain/Kitchen/PinFavorite.command';
import { settled } from '@gloups/domain/testing/turns';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Option from 'effect/Option';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';
import * as TestClock from 'effect/testing/TestClock';

import { Outbox } from '../src/Outbox.ts';
import { shownDay } from '../src/overlay.ts';
import { SavedBody, SavedCooking, SavedDay, SavedFavorites, SavedHabits, SavedMe, SavedShopping } from '../src/saved.ts';
import { hold } from './held.ts';
import { alex, copyOf, logged, monday, sam } from './fixtures.ts';
import { answers, eventually, makePhone, resembles, Server } from './phone.ts';

const day = { day: monday };
const person = { person: sam };

const session: CookingSession = {
  id: 'b-1',
  writtenBy: 'b-1',
  cookDate: '2026-12-21',
  slots: [],
  people: 1,
  inBox: false,
  minutes: 90,
  recipes: [],
  steps: [],
  shopping: [],
  boxes: [],
};

/** The titles of the day's meals, as the phone shows them now, and whether it is asking again. */
const seen = Effect.map(SavedDay.peek(day), (result) => ({
  meals: result.pipe(
    AsyncResult.value,
    Option.map(({ state }) =>
      Option.match(state, { onNone: () => [], onSome: ({ meals }) => Arr.map(meals, ({ id }) => id) }),
    ),
    Option.getOrNull,
  ),
  waiting: result.waiting,
}));

describe('what the phone saved', () => {
  it.effect('shows at once on a cold start with no network', () =>
    Effect.gen(function* () {
      yield* hold;
      const cooking = yield* Cooking;
      yield* cooking.import(sam, [BatchConfirmed.make({ batch: session, language: 'en' })], { commandId: 'held' });
      const api = yield* GloupsApi.Client;
      yield* api.CookingSheet.get(sam, { atLeast: { stream: `Cooking/${sam}`, version: 1 } });
      yield* api.Habits.get(sam, { atLeast: { stream: `Day/${monday}`, version: 5 } });
      const phone = yield* makePhone;
      const read = Effect.all(
        [
          SavedDay.get(day),
          SavedBody.get(person),
          SavedMe.get(person),
          SavedShopping.get(person),
          SavedFavorites.get(person),
          SavedCooking.get(person),
          SavedHabits.get(person),
        ],
        { concurrency: 'unbounded' },
      );
      const before = yield* read.pipe(Effect.provide(phone.app(sam)));

      yield* phone.network.goAway;
      const peek = Effect.all(
        [
          Effect.map(SavedDay.peek(day), AsyncResult.getOrThrow),
          Effect.map(SavedBody.peek(person), AsyncResult.getOrThrow),
          Effect.map(SavedMe.peek(person), AsyncResult.getOrThrow),
          Effect.map(SavedShopping.peek(person), AsyncResult.getOrThrow),
          Effect.map(SavedFavorites.peek(person), AsyncResult.getOrThrow),
          Effect.map(SavedCooking.peek(person), AsyncResult.getOrThrow),
          Effect.map(SavedHabits.peek(person), AsyncResult.getOrThrow),
        ],
        { concurrency: 1 },
      );
      yield* answers(peek.pipe(Effect.provide(phone.app(sam))), before);
      expect(before).toMatchObject([
        { cursor: 5, state: { value: { meals: [{ id: 'm-1' }, { id: 'm-2' }] } } },
        { state: { value: { weighIns: [{ kg: 72 }] } } },
        { state: { value: { plan: { paid: true } } } },
        { cursor: 2, state: { value: { items: [{ id: 'i-1' }, { id: 'i-2' }, { id: 'i-3' }, { checked: true }] } } },
        { cursor: 3, state: { value: { favorites: [{ id: 'f-1' }, { id: 'f-2', uses: 1 }] } } },
        { state: { value: { current: { id: 'b-1' } } } },
        // It says nothing of what it caught up with.
        { cursor: 0 },
      ]);
      expect(before[6].state).not.toEqual(Option.none());
    }).pipe(Effect.scoped, Effect.provide(Server)),
  );

  it.effect('is under that person’s name, and nobody else ever sees it', () =>
    Effect.gen(function* () {
      yield* hold;
      const phone = yield* makePhone;
      yield* Effect.all([SavedDay.get(day), SavedMe.get(person)], { concurrency: 1 }).pipe(Effect.provide(phone.app(sam)));
      const keys = yield* phone.store.keys;
      expect(keys).toHaveLength(2);
      expect(Arr.filter(keys, Str.startsWith('gloups.p.sam.'))).toEqual(keys);

      yield* phone.network.goAway;
      yield* answers(seen.pipe(Effect.provide(phone.app(alex))), { meals: null, waiting: false });
    }).pipe(Effect.scoped, Effect.provide(Server)),
  );
});

describe('a sheet being followed', () => {
  it.effect('stays when the network goes, and catches up when it is back', () =>
    Effect.gen(function* () {
      yield* hold;
      const phone = yield* makePhone;
      yield* Effect.gen(function* () {
        const following = yield* SavedDay.changes(day).pipe(Stream.runDrain, Effect.forkChild);
        yield* eventually(seen, { meals: ['m-1', 'm-2'], waiting: false });

        yield* phone.network.goAway;
        yield* eventually(seen, { meals: ['m-1', 'm-2'], waiting: true });
        const days = yield* Day;
        yield* days.send(logged({ mealId: 'm-9' })).pipe(Effect.provideService(CurrentPerson, { personId: sam }));
        yield* phone.network.comeBack;
        yield* TestClock.adjust('5 seconds');
        yield* eventually(seen, { meals: ['m-1', 'm-2', 'm-9'], waiting: false });
        yield* Fiber.interrupt(following);
      }).pipe(Effect.provide(phone.app(sam)));
    }).pipe(Effect.scoped, Effect.provide(Server)),
  );

  it.effect('says so when the phone has nothing to show and nobody answers', () =>
    Effect.gen(function* () {
      const phone = yield* makePhone;
      yield* phone.network.goAway;
      yield* answers(SavedDay.get(day).pipe(Effect.flip, Effect.provide(phone.app(sam))), { _tag: 'Unknown' });
    }).pipe(Effect.scoped, Effect.provide(Server)),
  );

  it.effect('ends when it is someone else’s', () =>
    Effect.gen(function* () {
      const phone = yield* makePhone;
      const theirs = SavedDay.get({ day: dayOf(alex, '2026-12-21') });
      yield* resembles(theirs.pipe(Effect.flip, Effect.provide(phone.app(sam))), {
        _tag: 'Rejected',
        rejection: { _tag: 'NotYours' },
      });
    }).pipe(Effect.scoped, Effect.provide(Server)),
  );

  it.effect('takes from the outbox what it shows, once the phone has stored it', () =>
    Effect.gen(function* () {
      const phone = yield* makePhone;
      const killed = yield* makePhone;
      yield* Effect.gen(function* () {
        const outbox = yield* Outbox;
        yield* outbox.add({ write: logged({ mealId: 'm-1' }) }, 'c-1');
        yield* outbox.flush;
        yield* resembles(outbox.current, { entries: [{ commandId: 'c-1' }] });
        const following = yield* SavedDay.changes(day).pipe(Stream.runDrain, Effect.forkChild);
        yield* eventually(seen, { meals: ['m-1'], waiting: false });
        yield* settled;
        for (const key of yield* phone.store.keys) {
          yield* killed.store.set(key, (yield* phone.store.get(key)) ?? '');
        }

        yield* TestClock.adjust('2 seconds');
        yield* outbox.current.pipe(
          Effect.map(({ entries }) => entries.length),
          eventually(0),
        );
        yield* answers(seen, { meals: ['m-1'], waiting: false });
        yield* Fiber.interrupt(following);
      }).pipe(Effect.provide(phone.app(sam)));

      // Killed in that second, the app still has the meal when it starts with no network.
      yield* killed.network.goAway;
      const shown = Effect.gen(function* () {
        const { entries } = yield* Effect.flatMap(Outbox, ({ current }) => current);
        const sheet = yield* Effect.map(SavedDay.peek(day), AsyncResult.value);
        return Arr.map(shownDay({ day: monday, sheet, entries }).meals, ({ id }) => id);
      });
      yield* answers(shown.pipe(Effect.provide(killed.app(sam))), ['m-1']);
    }).pipe(Effect.scoped, Effect.provide(Server)),
  );

  it.effect('takes from the outbox the lines and the favourites it shows', () =>
    Effect.gen(function* () {
      const phone = yield* makePhone;
      yield* Effect.gen(function* () {
        const outbox = yield* Outbox;
        const waits = Effect.map(outbox.current, ({ entries }) => Arr.map(entries, ({ commandId }) => commandId));
        yield* outbox.add({ write: AddShoppingItem.make({ ...person, itemId: 'i-1', name: 'Cod', quantity: null }) }, 'c-1');
        yield* outbox.add({ write: PinFavorite.make({ ...person, favorite: { ...copyOf('Rice'), id: 'f-1' } }) }, 'c-2');
        yield* outbox.flush;
        yield* answers(waits, ['c-1', 'c-2']);

        const cursorOf = <E>(sheet: AsyncResult.AsyncResult<{ readonly cursor: number }, E>) =>
          sheet.pipe(AsyncResult.value, Option.map(({ cursor }) => cursor), Option.getOrNull);
        const cursors = Effect.all(
          [Effect.map(SavedShopping.peek(person), cursorOf), Effect.map(SavedFavorites.peek(person), cursorOf)],
          { concurrency: 1 },
        );
        yield* Stream.merge(SavedShopping.changes(person), SavedFavorites.changes(person)).pipe(
          Stream.runDrain,
          Effect.forkChild,
        );
        yield* eventually(cursors, [1, 1]);
        yield* settled;
        yield* TestClock.adjust('2 seconds');
        yield* eventually(waits, []);
      }).pipe(Effect.provide(phone.app(sam)));
    }).pipe(Effect.scoped, Effect.provide(Server)),
  );
});
