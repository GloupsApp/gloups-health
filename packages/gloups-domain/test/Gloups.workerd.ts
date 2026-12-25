import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Domain from '@alchemy.run/domain';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import * as Test from '@alchemy.run/test/Vitest';
import * as Alchemy from 'alchemy';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Headers from 'effect/http/Headers';
import * as Layer from 'effect/Layer';
import * as RpcMiddleware from 'effect/rpc/RpcMiddleware';
import * as Schedule from 'effect/Schedule';
import * as Stream from 'effect/Stream';
import { expect } from 'vitest';

import { turnOf } from '../src/Coach/Turn.id.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { GloupsApi } from '../src/GloupsApi.api.ts';
import { monthIdOf } from '../src/Journal/Month.id.ts';
import { KitchenRunId } from '../src/Kitchen/KitchenRun.id.ts';
import { PersonId } from '../src/Person.id.ts';
import { addDays } from '../src/rules/calendar.ts';
import { type Food, rescaled } from '../src/rules/meal.ts';
import { Session } from '../src/Session.middleware.ts';
import { rice } from './Day.fixtures.ts';
import GloupsProbe from './Gloups.worker.ts';

/*
 * Everything Gloups is on Durable Objects, in a local workerd: that it all
 * hosts together, and that an erasure there forgets a person whose plate, week
 * and question are still being answered.
 */

const Stack = Alchemy.Stack(
  'GloupsProbe',
  {
    providers: Layer.merge(Cloudflare.providers(), DomainCloudflare.providers()),
    state: Alchemy.inMemoryState(),
  },
  Effect.map(GloupsProbe, ({ url }) => ({ url: url.as<string>() })),
);

const { afterAll, beforeAll, deploy, destroy, test } = Test.make({
  providers: Layer.merge(Cloudflare.providers(), DomainCloudflare.providers()),
  state: Alchemy.inMemoryState(),
  dev: true,
});
const stack = beforeAll(deploy(Stack), { timeout: 180_000 });
afterAll(destroy(Stack));

const eventually = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  check.pipe(Effect.sandbox, Effect.retry({ schedule: Schedule.spaced('200 millis'), times: 200 }));

const phoneOf = Effect.fnUntraced(function* (person: PersonId) {
  const { url } = yield* stack;
  const signed = RpcMiddleware.layerClient(Session, ({ next, request }) =>
    next({ ...request, headers: Headers.set(request.headers, 'authorization', person) }),
  );
  return yield* GloupsApi.client.pipe(
    Effect.provide(Layer.merge(Domain.protocolHttp(`${url}/api`), signed).pipe(Layer.provide(FetchHttpClient.layer))),
  );
});
type Phone = Effect.Success<ReturnType<typeof phoneOf>>;

const DAYS = 40;
const LAST = '2026-12-21';
const noon = Date.UTC(2026, 11, 21, 12);
const dates = Arr.makeBy(DAYS, (index) => addDays(LAST, -index));

/** Weeks of meals, and one of everything else, the model's work under way. */
const live = Effect.fnUntraced(function* (phone: Phone, person: PersonId) {
  const run = KitchenRunId.make(`${person}.run-1`);
  yield* Effect.forEach(
    dates,
    (date) =>
      phone.LogMeal({
        day: dayOf(person, date),
        mealId: `m-${date}`,
        eatenAt: noon,
        mealType: 'lunch',
        source: 'manual',
        title: 'Rice bowl',
        spread: 0,
        photos: [],
        items: [rice],
      }),
    { concurrency: 5, discard: true },
  );
  yield* phone.WeighIn({ person, at: noon, kg: 72 });
  yield* phone.ChangePantry({ person, add: ['rice'], remove: [] });
  yield* phone.AskEstimate({
    day: dayOf(person, LAST),
    readingId: 'r-1',
    mealId: 'p-1',
    aim: { _tag: 'NewMeal', evidence: { _tag: 'Words', text: 'a bowl of rice', spoken: false } },
    eatenAt: noon,
    language: 'en',
  });
  yield* phone.AskKitchen({
    run,
    language: 'en',
    wish: { _tag: 'Week', slots: [{ date: addDays(LAST, 1), mealType: 'dinner' }] },
  });
  yield* phone.AskCoach({ turn: turnOf(person, 'one'), message: 'What to eat?', language: 'en' });
});

/** All that is left of them to read. */
const left = Effect.fnUntraced(function* (phone: Phone, person: PersonId) {
  const history = yield* phone.MealHistory({ words: null });
  const sheets = yield* Effect.all(
    [
      phone.Me.get(person),
      phone.BodySheet.get(person),
      phone.DaySheet.get(dayOf(person, LAST)),
      phone.MonthBook.get(monthIdOf(person, '2026-12')),
      phone.Shelf.get(person),
      phone.Habits.get(person),
      phone.ShoppingSheet.get(person),
      phone.CookingSheet.get(person),
      phone.KitchenRunSheet.get(KitchenRunId.make(`${person}.run-1`)),
      phone.CoachTurnSheet.get(turnOf(person, 'one')),
      phone.Conversation.get(person),
    ],
    { concurrency: 'unbounded' },
  );
  return { history: history.entries, sheets: Arr.filter(sheets, (sheet) => sheet !== null) };
});

test(
  'adds up the biggest day there can be, exports it, and forgets it',
  Effect.gen(function* () {
    const robin = PersonId.make('robin');
    const phone = yield* phoneOf(robin);
    const day = dayOf(robin, LAST);
    const eats = (mealId: string, items: readonly Food[]) =>
      phone.LogMeal({
        day,
        mealId,
        eatenAt: noon,
        mealType: 'lunch',
        source: 'manual',
        title: mealId,
        spread: 1,
        photos: [],
        items,
      });
    const most = rescaled({ ...rice.portion, alcoholG: 1 }, 1e9);
    // Said again of next to nothing, each food could grow for ever.
    yield* eats('biggest', Arr.replicate({ ...rice, portion: { ...most, quantity: 1e-300 } }, 100));
    yield* Effect.forEach(
      Arr.range(0, 4),
      (place) => phone.ResizeMealItem({ day, mealId: 'biggest', itemId: `biggest.${place}`, quantity: 10_000 }),
      { concurrency: 1, discard: true },
    );
    yield* eats('usual', [rice]);

    const month = monthIdOf(robin, '2026-12');
    yield* phone.MonthBook.get(month).pipe(
      Effect.map((book) =>
        expect(book).toMatchObject({ days: [{ date: LAST, meals: [{ id: 'biggest', fatG: 1e7 }, { id: 'usual' }] }] }),
      ),
      eventually,
    );
    const exported = yield* phone.ExportMonth({ month: '2026-12' });
    expect(Arr.map(exported.meals, ({ title }) => title)).toEqual(['biggest', 'usual']);

    yield* phone.EraseAccount({ person: robin });
    yield* Effect.all([phone.DaySheet.get(day), phone.MonthBook.get(month)], { concurrency: 'unbounded' }).pipe(
      Effect.map((sheets) => expect(sheets).toEqual([null, null])),
      eventually,
    );
  }).pipe(Effect.scoped),
);

test(
  'forgets one person, whose model is still at work, and nobody else',
  Effect.gen(function* () {
    const sam = PersonId.make('sam');
    const alex = PersonId.make('alex');
    const phone = yield* phoneOf(sam);
    const other = yield* phoneOf(alex);
    yield* Effect.all([live(phone, sam), live(other, alex)], { concurrency: 1 });
    yield* left(phone, sam).pipe(
      Effect.map(({ sheets }) => expect(sheets).toHaveLength(11)),
      eventually,
    );

    yield* phone.EraseAccount({ person: sam });
    const nothing = { history: [], sheets: [] };
    yield* left(phone, sam).pipe(
      Effect.map((now) => expect(now).toEqual(nothing)),
      eventually,
    );
    // The model's runs stop, and write nothing on what is gone.
    yield* Effect.sleep('4 seconds');
    const after = yield* left(phone, sam);
    expect(after).toEqual(nothing);
    const account = yield* phone.ExportAccount({});
    expect(account).toMatchObject({ account: { email: null }, weighIns: [], months: [] });

    const theirs = yield* left(other, alex);
    expect(theirs.sheets).toHaveLength(11);
    const days = yield* other.MealHistory.entries({ words: null }).pipe(Stream.runCollect);
    expect(days).toHaveLength(DAYS);
  }).pipe(Effect.scoped),
);
