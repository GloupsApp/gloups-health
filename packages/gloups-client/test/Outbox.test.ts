import { QuotaExhausted } from '@gloups/domain/Account/QuotaExhausted.rejection';
import { Body } from '@gloups/domain/Body/Body.aggregate';
import { SyncHealth } from '@gloups/domain/Body/SyncHealth.command';
import { Day } from '@gloups/domain/Day/Day.aggregate';
import { EatPlanned } from '@gloups/domain/Day/EatPlanned.command';
import { NoteHunger } from '@gloups/domain/Day/NoteHunger.command';
import { PlanMeal } from '@gloups/domain/Day/PlanMeal.command';
import { RemoveMeal } from '@gloups/domain/Day/RemoveMeal.command';
import { RemoveMealItem } from '@gloups/domain/Day/RemoveMealItem.command';
import { RemovePlan } from '@gloups/domain/Day/RemovePlan.command';
import { ResizeMealItem } from '@gloups/domain/Day/ResizeMealItem.command';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { AddShoppingItem } from '@gloups/domain/Kitchen/AddShoppingItem.command';
import { ChangePantry } from '@gloups/domain/Kitchen/ChangePantry.command';
import { CheckShoppingItem } from '@gloups/domain/Kitchen/CheckShoppingItem.command';
import { Favorites } from '@gloups/domain/Kitchen/Favorites.aggregate';
import { MAX_FAVORITES } from '@gloups/domain/Kitchen/Favorites.state';
import { PinFavorite } from '@gloups/domain/Kitchen/PinFavorite.command';
import { ShoppingList } from '@gloups/domain/Kitchen/ShoppingList.aggregate';
import { RemoveShoppingItems } from '@gloups/domain/Kitchen/RemoveShoppingItems.command';
import { StartOver } from '@gloups/domain/Kitchen/StartOver.command';
import { StockUp } from '@gloups/domain/Kitchen/StockUp.command';
import { UnpinFavorite } from '@gloups/domain/Kitchen/UnpinFavorite.command';
import { UseFavorite } from '@gloups/domain/Kitchen/UseFavorite.command';
import { planOf } from '@gloups/domain/rules/planned';
import { Unauthorized } from '@gloups/domain/Session.middleware';
import { settled } from '@gloups/domain/testing/turns';
import { Throttled } from '@gloups/domain/Throttle.middleware';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Deferred from 'effect/Deferred';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import type * as Layer from 'effect/Layer';
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
import * as Rec from 'effect/Record';
import * as TestClock from 'effect/testing/TestClock';

import type { Outbox } from '../src/Outbox.ts';
import { asked, copyOf, logged, monday, noon, photographed, sam, tuesday } from './fixtures.ts';
import { answers, eventually, makePhone, resembles, restore, Server, stored, subscribed, summary } from './phone.ts';

const resized = (mealId: string, quantity = 200) => ({
  write: ResizeMealItem.make({ day: monday, mealId, itemId: `${mealId}.0`, quantity }),
});
const without = (mealId: string, line: number) => ({
  write: RemoveMealItem.make({ day: monday, mealId, itemId: `${mealId}.${line}` }),
});
const hungry = { write: NoteHunger.make({ day: monday, level: 'hungry' }) };

type Phone = Effect.Success<typeof makePhone>;
type Api = Effect.Success<typeof GloupsApi.Client>;
type Service = Outbox['Service'];

/** A phone of its own for each test, a server, and the way there of another phone of the same person. */
const phoneTest = <E>(
  name: string,
  test: (phone: Phone, other: Api) => Effect.Effect<void, E, Layer.Success<typeof Server>>,
) =>
  it.effect(name, () =>
    Effect.all([makePhone, GloupsApi.Client], { concurrency: 1 }).pipe(
      Effect.flatMap(([phone, other]) => test(phone, other)),
      Effect.scoped,
      Effect.provide(Server),
    ),
  );

const addAll = (outbox: Service, drafts: Readonly<Record<string, Parameters<Service['add']>[0]>>) =>
  Effect.forEach(Rec.toEntries(drafts), ([id, draft]) => outbox.add(draft, id), { concurrency: 1, discard: true });

const mondayMeals = Effect.gen(function* () {
  const days = yield* Day;
  return (yield* days.get(monday)).meals;
});

const dinner = { day: monday, mealType: 'dinner' } as const;
const planned = (title: string) => ({ write: PlanMeal.make({ ...dinner, plan: planOf({ title, totalKcal: 500 }) }) });
const eaten = (mealId: string, title: string) => ({
  write: EatPlanned.make({
    from: monday,
    to: monday,
    mealId,
    eatenAt: noon,
    mealType: 'dinner',
    dish: { title, batchId: null },
  }),
  plan: { mealType: 'dinner' as const, ...planOf({ title, totalKcal: 500 }) },
});
const plans = Effect.gen(function* () {
  const days = yield* Day;
  return Arr.map((yield* days.get(monday)).plans, ({ doneMealId, title }) => [title, doneMealId]);
});

describe('the outbox', () => {
  phoneTest('sends what was written with no network, once each and in order, under the ids it had', (phone) =>
    Effect.gen(function* () {
      phone.network.trouble = () => 'away';
      yield* phone.run((outbox) =>
        Effect.gen(function* () {
          yield* addAll(outbox, { 'c-1': { write: logged({ mealId: 'm-1' }) }, 'c-2': resized('m-1') });
          yield* outbox.add(resized('m-1'), 'c-2');
          yield* outbox.flush;
          yield* answers(summary(outbox), { waiting: ['c-1', 'c-2'], dropped: [] });
        }),
      );

      // The app starts again, and the network is back. One reply is lost on its way.
      phone.network.sent.length = 0;
      let losses = 1;
      phone.network.trouble = () => (losses-- > 0 ? 'lost reply' : null);
      yield* phone.run((outbox) =>
        Effect.gen(function* () {
          yield* outbox.flush;
          yield* outbox.flush;
          expect(phone.network.sent).toEqual(['c-1', 'c-1', 'c-2']);
          yield* answers(summary(outbox), { waiting: [], dropped: [] });
          yield* resembles(mondayMeals, [{ id: 'm-1', items: [{ portion: { quantity: 200 } }, {}] }]);
        }),
      );
    }),
  );

  phoneTest('sends nothing twice when it is asked twice at once', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* addAll(outbox, { 'c-1': { write: logged({ mealId: 'm-1' }) }, 'c-2': { write: logged({ mealId: 'm-2' }) } });
        yield* Effect.all([outbox.flush, outbox.flush, outbox.flush], { concurrency: 'unbounded' });
        expect(phone.network.sent).toEqual(['c-1', 'c-2']);
      }),
    ),
  );

  phoneTest('sends by itself what is added', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* outbox.add({ write: logged({ mealId: 'm-1' }) }, 'c-1');
        yield* eventually(summary(outbox), { waiting: [], dropped: [] });
        yield* answers(mondayMeals.pipe(Effect.map(Arr.length)), 1);
      }),
    ),
  );

  phoneTest('says when the phone could not store a write, and keeps nothing of it', (phone) =>
    Effect.gen(function* () {
      const full = { ...phone.store, set: () => Effect.fail(new KeyValueStore.KeyValueStoreError({ method: 'set', message: 'full' })) };
      const outcome = yield* phone.over(full)((outbox) =>
        Effect.gen(function* () {
          const refused = yield* outbox.add({ write: logged({ mealId: 'm-1' }) }, 'c-1').pipe(Effect.flip);
          yield* outbox.flush;
          return { refused: refused._tag, ...(yield* summary(outbox)) };
        }),
      );
      expect(outcome).toEqual({ refused: 'NotKept', waiting: [], dropped: [] });
      expect(phone.network.sent).toEqual([]);
    }),
  );

  phoneTest('still sends the rest when one stored write can no longer be read, which it keeps and tells', (phone) =>
    Effect.gen(function* () {
      const { network, store } = phone;
      network.trouble = () => 'away';
      yield* phone.run((outbox) =>
        addAll(outbox, { 'c-1': { write: logged({ mealId: 'm-1' }) }, 'c-2': { write: logged({ mealId: 'm-2' }) } }),
      );
      const [first] = (yield* stored(store)).entries;
      const strange = { commandId: 'c-1', from: 'another version of the app' };
      yield* restore(store, ({ entries }) => ({ entries: [strange, entries[1]] }));
      network.trouble = () => null;
      yield* phone.run((outbox) =>
        Effect.gen(function* () {
          yield* outbox.flush;
          yield* resembles(outbox.current, { unread: [strange] });
        }),
      );
      yield* resembles(mondayMeals, [{ id: 'm-2' }]);
      yield* resembles(stored(store), { unread: [strange] });

      // A version that reads it sends it.
      yield* restore(store, () => ({ unread: [first] }));
      yield* phone.run((outbox) =>
        Effect.gen(function* () {
          yield* outbox.flush;
          yield* resembles(outbox.current, { unread: [] });
        }),
      );
      yield* resembles(mondayMeals, [{ id: 'm-2' }, { id: 'm-1' }]);
    }),
  );

  phoneTest('is told only once of what can no longer be read', (phone) =>
    Effect.gen(function* () {
      phone.network.trouble = () => 'away';
      yield* phone.run((outbox) => outbox.add({ write: logged({ mealId: 'm-1' }) }, 'c-1'));
      yield* restore(phone.store, () => ({ entries: [], dropped: [{ reason: 'Unfit', from: 'another version' }] }));
      yield* phone.run((outbox) =>
        Effect.gen(function* () {
          yield* resembles(outbox.current, { entries: [], dropped: [], unread: [{ reason: 'Unfit' }] });
          yield* outbox.acknowledge;
          yield* resembles(outbox.current, { unread: [] });
        }),
      );
      yield* answers(phone.store.keys, []);
    }),
  );

  phoneTest('names the person in every key it stores, and leaves none behind', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        phone.network.trouble = () => 'away';
        yield* outbox.add({ write: logged({ mealId: 'm-1' }) }, 'c-1');
        yield* answers(phone.store.keys, ['gloups.p.sam.outbox']);
        yield* outbox.clear;
        yield* answers(phone.store.keys, []);
        phone.network.trouble = () => null;
        phone.network.sent.length = 0;
        yield* outbox.flush;
        expect(phone.network.sent).toEqual([]);
      }),
    ),
  );
});

describe('an answer that is no yes', () => {
  phoneTest('of nobody, or for nobody signed in, makes everything wait, and it tries again in a minute', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        for (const trouble of ['away', { fails: Unauthorized.make() }] as const) {
          phone.network.trouble = () => trouble;
          phone.network.sent.length = 0;
          yield* addAll(outbox, { 'c-1': { write: logged({ mealId: 'm-1' }) }, 'c-2': { write: logged({ mealId: 'm-2' }) } });
          yield* outbox.flush;
          phone.network.sent.length = 0;
          yield* outbox.flush;
          expect(phone.network.sent).toEqual(['c-1']);
          yield* answers(summary(outbox), { waiting: ['c-1', 'c-2'], dropped: [] });
        }
        phone.network.trouble = () => null;
        yield* TestClock.adjust('1 minute');
        yield* eventually(summary(outbox), { waiting: [], dropped: [] });
      }),
    ),
  );

  phoneTest('to calm down makes everything wait a minute, even when the app asks', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        let throttled = true;
        phone.network.trouble = () => (throttled ? { fails: Throttled.make() } : null);
        yield* addAll(outbox, { 'c-1': { write: logged({ mealId: 'm-1' }) }, 'c-2': { write: logged({ mealId: 'm-2' }) } });
        yield* outbox.flush;
        throttled = false;
        yield* outbox.flush;
        yield* TestClock.adjust('59 seconds');
        expect(phone.network.sent).toEqual(['c-1']);
        yield* TestClock.adjust('1 second');
        yield* eventually(summary(outbox), { waiting: [], dropped: [] });
        expect(phone.network.sent).toEqual(['c-1', 'c-1', 'c-2']);
      }),
    ),
  );

  phoneTest('for want of an analysis holds that meal until the next one, and nothing else', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        // The server of these tests has a clock of its own, so its refusal is given here.
        const midnight = Duration.toMillis('24 hours');
        let analyses = 3;
        phone.network.trouble = (tag) =>
          tag !== 'AskEstimate' || analyses-- > 0 ? null : { fails: QuotaExhausted.make({ resetsAt: midnight }) };
        yield* addAll(outbox, {
          'c-1': { write: asked({ mealId: 'm-1' }) },
          'c-2': { write: asked({ mealId: 'm-2' }) },
          'c-3': { write: asked({ mealId: 'm-3' }) },
          'c-4': { write: asked({ mealId: 'm-4' }) },
          'c-5': { write: asked({ mealId: 'm-5' }) },
          'c-6': { write: logged({ mealId: 'm-4' }) },
          'c-7': { write: logged({ mealId: 'm-6' }) },
        });
        yield* outbox.flush;
        yield* answers(summary(outbox), { waiting: ['c-4', 'c-5', 'c-6'], dropped: [] });

        phone.network.sent.length = 0;
        phone.network.trouble = () => null;
        yield* subscribed;
        yield* TestClock.adjust('22 hours');
        yield* outbox.flush;
        yield* TestClock.adjust('1 hour');
        expect(phone.network.sent).toEqual([]);
        yield* TestClock.adjust('1 hour');
        yield* eventually(summary(outbox), { waiting: [], dropped: [] });
        expect(phone.network.sent).toEqual(['c-4', 'c-5', 'c-6']);
      }),
    ),
  );

  phoneTest('for want of an analysis keeps every plate, and asks again at once for someone who has just subscribed', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* Effect.forEach(Arr.range(1, 5), (n) => outbox.add({ write: asked({ mealId: `m-${n}` }) }, `c-${n}`), {
          concurrency: 1,
        });
        yield* outbox.flush;
        yield* subscribed;
        yield* outbox.flush;
        yield* answers(summary(outbox), { waiting: ['c-4', 'c-5'], dropped: [] });
        yield* outbox.retry;
        yield* answers(summary(outbox), { waiting: [], dropped: [] });
      }),
    ),
  );

  phoneTest('ever drops the write, and says so until it was read', (phone) =>
    Effect.gen(function* () {
      const dropped = [['c-3', 'LastItem']];
      yield* phone.run((outbox) =>
        Effect.gen(function* () {
          yield* addAll(outbox, {
            'c-1': { write: logged({ mealId: 'm-1' }) },
            'c-2': without('m-1', 0),
            'c-3': without('m-1', 1),
            'c-4': hungry,
          });
          yield* outbox.flush;
          yield* answers(summary(outbox), { waiting: [], dropped });
          const days = yield* Day;
          yield* resembles(days.get(monday), { hunger: 'hungry' });
        }),
      );
      yield* phone.run((outbox) =>
        Effect.gen(function* () {
          yield* resembles(summary(outbox), { dropped });
          yield* outbox.acknowledge;
          yield* answers(summary(outbox), { waiting: [], dropped: [] });
        }),
      );
    }),
  );

  phoneTest('but a crash is tried five times over half a day, and holds back that meal only', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        phone.network.trouble = (_, id) => (id === 'c-1' ? 'defect' : null);
        yield* addAll(outbox, { 'c-1': { write: logged({ mealId: 'm-1' }) }, 'c-2': resized('m-1'), 'c-3': { write: logged({ mealId: 'm-2' }) } });
        yield* outbox.flush;
        expect(phone.network.sent).toEqual(['c-1', 'c-3']);
        phone.network.sent.length = 0;
        for (const wait of ['1 minute', '10 minutes', '1 hour', '12 hours'] as const) {
          yield* answers(summary(outbox), { waiting: ['c-1', 'c-2'], dropped: [] });
          yield* TestClock.adjust(wait);
          // One that is under way ends first.
          yield* outbox.flush;
        }
        expect(phone.network.sent).toEqual(['c-1', 'c-1', 'c-1', 'c-1', 'c-2']);
        // What was written on that meal finds no meal.
        yield* answers(summary(outbox), {
          waiting: [],
          dropped: [
            ['c-1', 'Broken'],
            ['c-2', 'MealNotFound'],
          ],
        });
      }),
    ),
  );

  phoneTest('for a week drops the write without sending it', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        phone.network.trouble = () => 'away';
        yield* outbox.add({ write: logged({ mealId: 'm-1' }) }, 'c-1');
        yield* TestClock.adjust('7 days');
        yield* answers(summary(outbox), { waiting: ['c-1'], dropped: [] });
        yield* TestClock.adjust('1 minute');
        phone.network.sent.length = 0;
        yield* outbox.flush;
        yield* answers(summary(outbox), { waiting: [], dropped: [['c-1', 'Expired']] });
        expect(phone.network.sent).toEqual([]);
      }),
    ),
  );
});

describe('a write someone gives up', () => {
  phoneTest('takes with it what was done to the meal it was to bring, and nothing else', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        phone.network.trouble = () => 'away';
        yield* addAll(outbox, {
          'c-1': { write: logged({ mealId: 'm-1' }) },
          'c-2': resized('m-1'),
          'c-3': { write: logged({ mealId: 'm-2' }) },
          'c-4': resized('m-2'),
          'c-5': resized('m-2', 300),
        });
        yield* outbox.forget('c-1');
        yield* answers(summary(outbox), { waiting: ['c-3', 'c-4', 'c-5'], dropped: [] });
        yield* outbox.forget('c-4');
        yield* answers(summary(outbox), { waiting: ['c-3', 'c-5'], dropped: [] });
      }),
    ),
  );

  phoneTest('is given up under the id it had, though its plan went and it became a meal like any other', (phone, other) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* outbox.add(planned('Soup'), 'c-1');
        yield* outbox.flush;
        yield* other.PlanMeal(planned('Pizza').write);
        phone.network.trouble = (tag) => (tag === 'LogMeal' ? 'away' : null);
        yield* outbox.add(eaten('m-1', 'Soup'), 'c-2');
        yield* outbox.flush;
        yield* resembles(outbox.current, { entries: [{}, { draft: { write: { _tag: 'LogMeal' } } }] });
        // The server knows the first id by the write it refused.
        expect(new Set(phone.network.sent).size).toBe(3);

        yield* outbox.forget('c-2');
        phone.network.trouble = () => null;
        yield* outbox.retry;
        yield* answers(summary(outbox), { waiting: [], dropped: [] });
        yield* answers(mondayMeals, []);
      }),
    ),
  );

  phoneTest('leaves the meal typed in instead of the one that waited to be read', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        phone.network.trouble = () => 'away';
        yield* addAll(outbox, { 'c-1': { write: asked({ mealId: 'm-1' }) }, 'c-2': { write: logged({ mealId: 'm-1' }) }, 'c-3': resized('m-1') });
        yield* outbox.forget('c-1');
        phone.network.trouble = () => null;
        yield* outbox.flush;
        yield* resembles(mondayMeals, [{ id: 'm-1', items: [{ portion: { quantity: 200 } }, {}] }]);
      }),
    ),
  );
});

describe('the shopping list', () => {
  const add = (itemId: string) => ({
    write: AddShoppingItem.make({ person: sam, itemId, name: `Line ${itemId}`, quantity: null }),
  });
  const tick = (itemId: string) => ({ write: CheckShoppingItem.make({ person: sam, itemId, checked: true }) });
  const without = (...itemIds: readonly string[]) => ({ write: RemoveShoppingItems.make({ person: sam, itemIds }) });
  const bought = (name: string, dish: string | null = null) => ({
    write: StockUp.make({
      person: sam,
      lines: [{ name, quantity: null, alternative: null, usedFor: null }],
      plannedFor: dish === null ? null : { date: '2026-12-21', mealType: 'dinner', title: dish },
      batchId: null,
      weekId: null,
    }),
  });
  const items = Effect.gen(function* () {
    const lists = yield* ShoppingList;
    return (yield* lists.get(sam)).items;
  });
  const atHome = (word: string) => ({ write: ChangePantry.make({ person: sam, add: [word], remove: [] }) });
  const pantry = Effect.gen(function* () {
    const lists = yield* ShoppingList;
    return (yield* lists.get(sam)).pantry;
  });
  const listed = Effect.map(items, Arr.map(({ checked, id }) => [id, checked]));
  const names = Effect.map(items, Arr.map(({ name }) => name));

  /** Lentils are planned for dinner, and what they need is on the list. */
  const lentils = (outbox: Service) =>
    addAll(outbox, { 'l-1': planned('Lentils'), 'l-2': bought('Lentils', 'Lentils') }).pipe(Effect.andThen(outbox.flush));

  phoneTest('is left as it was by a dish given up, whatever was done with that dish', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* lentils(outbox);
        phone.network.trouble = () => 'away';
        yield* addAll(outbox, {
          'c-1': planned('Soup'),
          'c-2': bought('Leeks', 'Soup'),
          'c-3': add('i-1'),
          'c-4': eaten('m-1', 'Soup'),
          'c-5': resized('m-1'),
        });
        yield* outbox.forget('c-1');
        yield* answers(summary(outbox), { waiting: ['c-3'], dropped: [] });
        phone.network.trouble = () => null;
        yield* outbox.flush;
        yield* answers(plans, [['Lentils', null]]);
        yield* answers(names, ['Lentils', 'Line i-1']);
        yield* answers(mondayMeals, []);
      }),
    ),
  );

  phoneTest('keeps what is for the dish that came in place of one given up', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        phone.network.trouble = () => 'away';
        yield* addAll(outbox, {
          'c-1': planned('Soup'),
          'c-2': bought('Leeks', 'Soup'),
          'c-3': { write: RemovePlan.make({ ...dinner, dish: { title: 'Soup', batchId: null } }) },
          'c-4': planned('Pizza'),
          'c-5': bought('Flour', 'Pizza'),
        });
        yield* outbox.forget('c-1');
        yield* answers(summary(outbox), { waiting: ['c-3', 'c-4', 'c-5'], dropped: [] });
        phone.network.trouble = () => null;
        yield* outbox.flush;
        yield* answers(plans, [['Pizza', null]]);
        yield* answers(names, ['Flour']);
      }),
    ),
  );

  phoneTest('buys nothing for a dish the server broke on until it was dropped', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* lentils(outbox);
        phone.network.trouble = (_, id) => (id === 'c-1' ? 'defect' : null);
        yield* addAll(outbox, {
          'c-1': planned('Soup'),
          'c-2': bought('Leeks', 'Soup'),
          'c-3': eaten('m-1', 'Soup'),
          'c-4': hungry,
        });
        yield* outbox.flush;
        for (const wait of ['1 minute', '10 minutes', '1 hour', '12 hours'] as const) {
          yield* answers(summary(outbox), { waiting: ['c-1', 'c-2', 'c-3'], dropped: [] });
          yield* TestClock.adjust(wait);
          yield* outbox.flush;
        }
        yield* answers(summary(outbox), {
          waiting: [],
          dropped: [
            ['c-1', 'Broken'],
            ['c-2', 'Broken'],
            ['c-3', 'Broken'],
          ],
        });
        yield* answers(plans, [['Lentils', null]]);
        yield* answers(names, ['Lentils']);
      }),
    ),
  );

  phoneTest('buys nothing the pantry was said to hold just before, even when the server broke on that', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        let isBroken = true;
        phone.network.trouble = (_, id) => (id === 'c-1' && isBroken ? 'defect' : null);
        yield* addAll(outbox, {
          'c-1': { write: ChangePantry.make({ person: sam, add: ['Salt'], remove: [] }) },
          'c-2': bought('Salt'),
          'c-3': bought('Cod'),
          'c-4': hungry,
        });
        yield* outbox.flush;
        yield* answers(summary(outbox), { waiting: ['c-1', 'c-2', 'c-3'], dropped: [] });
        isBroken = false;
        yield* TestClock.adjust('1 minute');
        yield* eventually(summary(outbox), { waiting: [], dropped: [] });
        yield* answers(names, ['Cod']);
      }),
    ),
  );

  phoneTest('and the pantry keep what another phone added while this one had no network', (phone, other) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* addAll(outbox, { 'c-1': add('milk'), 'c-2': atHome('salt') });
        yield* outbox.flush;

        phone.network.trouble = () => 'away';
        yield* addAll(outbox, { 'c-3': without('milk'), 'c-4': atHome('oil') });
        yield* other.AddShoppingItem(add('bread').write);
        yield* other.ChangePantry(atHome('flour').write);

        phone.network.trouble = () => null;
        yield* outbox.retry;
        yield* answers(summary(outbox), { waiting: [], dropped: [] });
        yield* answers(listed, [['bread', false]]);
        yield* answers(pantry, ['salt', 'flour', 'oil']);
      }),
    ),
  );

  phoneTest('lets go of a line that another phone took off already', (phone, other) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* addAll(outbox, { 'c-1': add('milk') });
        yield* outbox.flush;
        phone.network.trouble = () => 'away';
        yield* addAll(outbox, { 'c-2': tick('milk'), 'c-3': without('milk') });
        yield* other.RemoveShoppingItems(without('milk').write);
        phone.network.trouble = () => null;
        yield* outbox.retry;
        yield* answers(summary(outbox), { waiting: [], dropped: [] });
      }),
    ),
  );

  phoneTest('and the day never take another dish for the one that was on the screen', (phone, other) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* addAll(outbox, { 'c-1': planned('Chicken') });
        yield* outbox.flush;
        phone.network.trouble = () => 'away';
        const unplanned = { write: RemovePlan.make({ ...dinner, dish: { title: 'Chicken', batchId: null } }) };
        yield* addAll(outbox, { 'c-2': eaten('m-1', 'Chicken'), 'c-3': unplanned });
        yield* other.PlanMeal(planned('Pizza').write);
        phone.network.trouble = () => null;
        yield* outbox.retry;
        // The pizza is still to be eaten, and the chicken was: it is a meal like any other.
        yield* answers(plans, [['Pizza', null]]);
        yield* resembles(mondayMeals, [{ id: 'm-1', title: 'Chicken', mealType: 'dinner', eatenAt: noon }]);
        yield* answers(summary(outbox), { waiting: [], dropped: [] });
      }),
    ),
  );

  // Nothing on the day says which meal the soup became once another plan is there. Twice is mended by hand, a loss is not.
  phoneTest('and the day hold a dish twice that two phones ate, rather than lose one, once its plan has gone', (phone, other) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* outbox.add(planned('Soup'), 'c-1');
        yield* outbox.flush;
        phone.network.trouble = () => 'away';
        yield* outbox.add(eaten('m-1', 'Soup'), 'c-2');
        yield* other.EatPlanned(eaten('m-2', 'Soup').write);
        yield* other.PlanMeal(planned('Pizza').write);
        phone.network.trouble = () => null;
        yield* outbox.retry;
        yield* resembles(mondayMeals, [{ id: 'm-2' }, { id: 'm-1' }]);
      }),
    ),
  );

  phoneTest('takes its writes in the order they were made, even when the server broke on one', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        let isBroken = true;
        phone.network.trouble = (_, id) => (id === 'c-1' && isBroken ? 'defect' : null);
        yield* addAll(outbox, { 'c-1': add('i-1'), 'c-2': without('i-1'), 'c-3': add('i-2'), 'c-4': hungry });
        yield* outbox.flush;
        yield* answers(summary(outbox), { waiting: ['c-1', 'c-2', 'c-3'], dropped: [] });
        isBroken = false;
        yield* TestClock.adjust('1 minute');
        yield* eventually(summary(outbox), { waiting: [], dropped: [] });
        yield* answers(listed, [['i-2', false]]);
      }),
    ),
  );

  phoneTest('loses with a write given up what was done to its lines, and nothing else', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        phone.network.trouble = () => 'away';
        yield* addAll(outbox, {
          'c-1': add('i-1'),
          'c-2': tick('i-1'),
          'c-3': bought('Cod'),
          'c-4': tick('c-3.0'),
          'c-5': add('i-2'),
          'c-6': tick('i-2'),
        });
        yield* outbox.forget('c-1');
        yield* answers(summary(outbox), { waiting: ['c-3', 'c-4', 'c-5', 'c-6'], dropped: [] });
        yield* outbox.forget('c-3');
        yield* answers(summary(outbox), { waiting: ['c-5', 'c-6'], dropped: [] });
        phone.network.trouble = () => null;
        yield* outbox.flush;
        yield* answers(listed, [['i-2', true]]);
      }),
    ),
  );
});

describe('a favourite', () => {
  const uses = (favoriteId: string, times: number) => ({
    write: UseFavorite.make({ person: sam, favoriteId }),
    uses: times,
  });
  const pin = (id: string) => ({ write: PinFavorite.make({ person: sam, favorite: { ...copyOf('Rice'), id } }) });

  phoneTest('is pinned and used with no network, each use once though an answer was lost', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        phone.network.trouble = () => 'away';
        yield* addAll(outbox, { 'c-1': pin('f-1'), 'c-2': uses('f-1', 0), 'c-3': pin('f-2'), 'c-4': uses('f-2', 0) });
        yield* outbox.forget('c-3');
        yield* answers(summary(outbox), { waiting: ['c-1', 'c-2'], dropped: [] });
        let losses = 2;
        phone.network.trouble = () => (losses-- > 0 ? 'lost reply' : null);
        yield* outbox.flush;
        yield* outbox.flush;
        yield* outbox.flush;
        yield* answers(summary(outbox), { waiting: [], dropped: [] });
        const favorites = yield* Favorites;
        yield* resembles(favorites.get(sam), { favorites: [{ id: 'f-1', uses: 1 }] });
      }),
    ),
  );
});

describe('favourites', () => {
  phoneTest('are pinned after the one that makes room for them, even when the server broke on that', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const pinned = (id: string) => ({ person: sam, favorite: { ...copyOf('Rice'), id } });
        yield* Effect.forEach(Arr.range(1, MAX_FAVORITES), (n) => api.PinFavorite(pinned(`f-${n}`), { commandId: `p-${n}` }), {
          concurrency: 1,
          discard: true,
        });
        let isBroken = true;
        phone.network.trouble = (_, id) => (id === 'c-1' && isBroken ? 'defect' : null);
        yield* addAll(outbox, {
          'c-1': { write: UnpinFavorite.make({ person: sam, favoriteId: 'f-1' }) },
          'c-2': { write: PinFavorite.make(pinned('f-new')) },
          'c-3': hungry,
        });
        yield* outbox.flush;
        yield* answers(summary(outbox), { waiting: ['c-1', 'c-2'], dropped: [] });
        isBroken = false;
        yield* TestClock.adjust('1 minute');
        yield* eventually(summary(outbox), { waiting: [], dropped: [] });
        const favorites = yield* Favorites;
        const held = yield* favorites.get(sam);
        const ids = Arr.map(held.favorites, ({ id }) => id);
        expect([ids.length, ids.includes('f-1'), ids.includes('f-new')]).toEqual([MAX_FAVORITES, false, true]);
      }),
    ),
  );
});

describe('a health sync', () => {
  const synced = (steps: number, weights: readonly { at: number; kg: number }[] = []) => ({
    write: SyncHealth.make({ person: sam, activity: [{ date: '2026-12-21', activeKcal: steps, steps }], weights }),
  });

  phoneTest('the server broke on holds back a later one of the same day', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        let isBroken = true;
        phone.network.trouble = (_, id) => (id === 'c-1' && isBroken ? 'defect' : null);
        yield* addAll(outbox, { 'c-1': synced(100), 'c-2': synced(900) });
        yield* outbox.flush;
        yield* answers(summary(outbox), { waiting: ['c-1', 'c-2'], dropped: [] });
        isBroken = false;
        yield* TestClock.adjust('1 minute');
        yield* eventually(summary(outbox), { waiting: [], dropped: [] });
        const bodies = yield* Body;
        const { activity } = yield* bodies.get(sam);
        expect(activity).toMatchObject([{ steps: 900, activeKcal: 900 }]);
      }),
    ),
  );
});

describe('a write that landed', () => {
  phoneTest('stays until each sheet it changed has it, a restart included', (phone) =>
    Effect.gen(function* () {
      yield* phone.run((outbox) =>
        outbox.add({ write: logged({ mealId: 'm-1' }) }, 'c-1').pipe(Effect.andThen(outbox.flush)),
      );
      yield* phone.run((outbox) =>
        Effect.gen(function* () {
          const stream = `Day/${monday}`;
          const kept = outbox.current.pipe(Effect.map(({ entries }) => Arr.map(entries, ({ committed }) => committed)));
          yield* answers(kept, [[{ stream, version: 1 }]]);
          yield* outbox.seen(stream, 0);
          yield* outbox.seen('Day/sam.2026-12-22', 9);
          yield* answers(kept.pipe(Effect.map(Arr.length)), 1);
          yield* outbox.seen(stream, 1);
          yield* answers(kept, []);
        }),
      );
    }),
  );

  phoneTest('is forgotten after a week by a phone that never looked at its day again', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* outbox.add({ write: logged({ mealId: 'm-1' }) }, 'c-1');
        yield* outbox.flush;
        yield* TestClock.adjust('8 days');
        yield* outbox.flush;
        yield* resembles(outbox.current, { entries: [] });
        expect(phone.network.sent).toEqual(['c-1']);
      }),
    ),
  );
});

describe('a command that cannot wait', () => {
  const days = [monday];
  const removed = (mealId: string) => ({ write: RemoveMeal.make({ day: monday, mealId }) });
  /** The server clears the day, as when someone starts their week over. */
  const cleared = (outbox: Service) =>
    Effect.flatMap(GloupsApi.Client, (api) =>
      outbox.inTurn(days, api.StartOver(StartOver.make({ person: sam, days }), { commandId: 'over' })),
    );
  /** The network goes under these writes, and comes back. */
  const written = (phone: Phone, outbox: Service, drafts: Parameters<typeof addAll>[1]) =>
    Effect.gen(function* () {
      phone.network.trouble = () => 'away';
      yield* addAll(outbox, drafts);
      yield* outbox.flush;
      phone.network.trouble = () => null;
      phone.network.sent.length = 0;
    });

  phoneTest('goes after what waits on the plans of its days, in the order it was made', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* written(phone, outbox, {
          'c-1': { write: logged({ mealId: 'm-1' }) },
          'c-2': planned('Soup'),
          'c-3': { write: AddShoppingItem.make({ person: sam, itemId: 'i-1', name: 'Milk', quantity: null }) },
          'c-4': eaten('m-2', 'Soup'),
        });
        yield* cleared(outbox);
        expect(Arr.take(phone.network.sent, 4)).toEqual(['c-2', 'c-3', 'c-4', 'over']);
        yield* answers(plans, [['Soup', 'm-2']]);
        // The others go too, now that somebody answers.
        yield* eventually(summary(outbox), { waiting: [], dropped: [] });
      }),
    ),
  );

  phoneTest('waits for no photo, nor for the plans of another day', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* outbox.add(planned('Soup'), 'c-1');
        yield* outbox.flush;
        phone.photos.files.set('plate.jpg', new Uint8Array([1]));
        phone.photos.uploading = Effect.never;
        yield* outbox.add({ write: photographed('m-1'), photo: 'plate.jpg' }, 'c-2');
        yield* outbox.add({ write: PlanMeal.make({ ...planned('Pizza').write, day: tuesday }) }, 'c-3');
        yield* settled;
        yield* cleared(outbox);
        expect(phone.network.sent).toEqual(['c-1', 'over']);
        yield* answers(plans, []);
        yield* answers(summary(outbox), { waiting: ['c-2', 'c-3'], dropped: [] });
      }),
    ),
  );

  phoneTest('goes before all that was written on other things', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* written(phone, outbox, {
          'c-1': { write: logged({ mealId: 'm-1' }) },
          'c-2': { write: logged({ mealId: 'm-2' }) },
          'c-3': { write: logged({ mealId: 'm-3' }) },
        });
        yield* Effect.all([outbox.flush, cleared(outbox)], { concurrency: 'unbounded' });
        expect(phone.network.sent).toEqual(['c-1', 'over', 'c-2', 'c-3']);
      }),
    ),
  );

  phoneTest('is not sent while something before it cannot be, however often it is asked for', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* outbox.add(planned('Soup'), 'c-1');
        yield* outbox.flush;
        yield* written(phone, outbox, { 'c-2': eaten('m-1', 'Soup') });
        for (const trouble of ['away', 'defect', { fails: Throttled.make() }] as const) {
          phone.network.trouble = () => trouble;
          for (const _ of Arr.range(1, 6)) {
            yield* cleared(outbox).pipe(Effect.flip, answers({ _tag: 'StillWaiting' }));
          }
        }
        expect(phone.network.sent).not.toContain('over');
        yield* answers(summary(outbox), { waiting: ['c-2'], dropped: [] });
        yield* answers(plans, [['Soup', null]]);
      }),
    ),
  );

  for (const { before, name, offline } of [
    { name: 'before the server heard of it', before: [], offline: ['c-2'] },
    { name: 'after the server heard of it', before: ['c-2'], offline: [] },
  ]) {
    phoneTest(`goes after a planned meal eaten by mistake was taken off, ${name}`, (phone) =>
      phone.run((outbox) =>
        Effect.gen(function* () {
          const eat = (ids: readonly string[]) => Rec.fromEntries(Arr.map(ids, (id) => [id, eaten('m-1', 'Soup')]));
          yield* addAll(outbox, { 'c-1': planned('Soup'), ...eat(before) });
          yield* outbox.flush;
          yield* written(phone, outbox, { ...eat(offline), 'c-3': resized('m-1', 50), 'c-4': removed('m-1') });
          yield* cleared(outbox);
          expect(phone.network.sent).toEqual([...offline, 'c-3', 'c-4', 'over']);
          yield* answers(plans, []);
          yield* answers(mondayMeals, []);
        }),
      ),
    );
  }

  phoneTest('does not wait for a meal taken off that was never planned', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        phone.photos.files.set('plate.jpg', new Uint8Array([1]));
        phone.photos.uploading = Effect.never;
        yield* outbox.add({ write: photographed('m-1'), photo: 'plate.jpg' }, 'c-1');
        yield* outbox.add(removed('m-1'), 'c-2');
        yield* settled;
        yield* cleared(outbox);
        expect(phone.network.sent).toEqual(['over']);
        yield* answers(summary(outbox), { waiting: ['c-1', 'c-2'], dropped: [] });
      }),
    ),
  );

  phoneTest('goes before what is planned after it was asked for', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        yield* written(phone, outbox, { 'c-1': planned('Soup') });
        const replied = yield* Deferred.make<void>();
        const slow = yield* outbox.inTurn([], Deferred.await(replied)).pipe(Effect.forkChild);
        yield* settled;
        const clearing = yield* cleared(outbox).pipe(Effect.forkChild);
        yield* settled;
        yield* outbox.add(planned('Pizza'), 'c-2');
        yield* Deferred.succeed(replied, undefined);
        yield* Fiber.join(slow);
        yield* Fiber.join(clearing);
        yield* outbox.retry;
        expect(phone.network.sent).toEqual(['c-1', 'over', 'c-2']);
        yield* answers(plans, [['Pizza', null]]);
      }),
    ),
  );

  phoneTest('loses no meal eaten while it is on its way', (phone) =>
    phone.run((outbox) =>
      Effect.gen(function* () {
        const replied = yield* Deferred.make<void>();
        yield* outbox.add(planned('Soup'), 'c-1');
        yield* outbox.flush;
        const api = yield* GloupsApi.Client;
        const over = api.StartOver(StartOver.make({ person: sam, days }), { commandId: 'over' });
        const telling = yield* outbox
          .inTurn(days, Effect.andThen(over, Deferred.await(replied)))
          .pipe(Effect.forkChild);
        yield* eventually(plans, []);
        yield* outbox.add(eaten('m-1', 'Soup'), 'c-2');
        yield* settled;
        expect(phone.network.sent).toEqual(['c-1', 'over']);

        yield* Deferred.succeed(replied, undefined);
        yield* Fiber.join(telling);
        yield* eventually(summary(outbox), { waiting: [], dropped: [] });
        yield* resembles(mondayMeals, [{ id: 'm-1', title: 'Soup', items: [{ portion: { kcal: 500 } }] }]);
      }),
    ),
  );
});
