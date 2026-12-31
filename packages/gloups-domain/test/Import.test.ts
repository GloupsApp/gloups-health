import * as Domain from '@alchemy.run/domain';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Num from 'effect/Number';
import * as Order from 'effect/Order';
import * as Rec from 'effect/Record';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';
import * as Struct from 'effect/Struct';

import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { assembleExport } from '../src/Export/assemble-export.ts';
import { Gloups, GloupsHandlers } from '../src/Gloups.model.ts';
import { GloupsApi } from '../src/GloupsApi.api.ts';
import { type PersonRows, TABLES } from '../src/Import/PersonRows.ts';
import { currentAt, draftAt } from '../src/Kitchen/Cooking.state.ts';
import { byUse } from '../src/Kitchen/Favorites.state.ts';
import { PersonId } from '../src/Person.id.ts';
import { addDays } from '../src/rules/calendar.ts';
import { daySummary } from '../src/rules/day.ts';
import { type Portion, totalsOf } from '../src/rules/meal.ts';
import { analysesState, questionsState } from '../src/rules/quota.ts';
import { Session } from '../src/Session.middleware.ts';
import { Throttle } from '../src/Throttle.middleware.ts';
import { model, outside } from './Gloups.fixtures.ts';
import { bring, changed, historiesOf, refused, rowsOf } from './Import.fixtures.ts';
import golden from './Import.golden.json' with { type: 'json' };
import * as kept from './Import.kept.ts';

const ada = PersonId.make(kept.ada);
const now = Date.parse(kept.now);
const utc = DateTime.makeUnsafe;

/** The columns nothing takes, and why. */
const LEFT: Readonly<Partial<Record<keyof typeof golden.columns, readonly string[]>>> = {
  // The sign-in library keeps the first five; the last is when it last wrote the row.
  user: ['email', 'emailVerified', 'name', 'image', 'updatedAt'],
  // There was one store, and there still is.
  subscription: ['provider'],
  // The name the phone gave a send, which is now the meal's own.
  meal: ['requestId'],
  // No screen of the new app says which photo shows which food, or when it was taken.
  mealItem: ['photoId'],
  mealPhoto: ['takenAt'],
};

/** The tables that hold nothing a person did: the import copies them as they are, or not at all. */
const ELSEWHERE = [
  'account',
  'additive',
  'aiSpend',
  'analysisCache',
  'catalogEntry',
  'oauthAccessToken',
  'oauthClient',
  'oauthClientAssertion',
  'oauthClientResource',
  'oauthConsent',
  'oauthRefreshToken',
  'oauthResource',
  'product',
  'session',
  'verification',
];

describe('the tables of the old server', () => {
  it('are all taken, or said not to be', () => {
    expect([...Rec.keys(TABLES), ...ELSEWHERE].sort()).toEqual(Rec.keys(golden.columns).sort());
  });

  it.each(Rec.keys(TABLES))('have every column of %s taken, or said not to be', (table) => {
    const fields: Readonly<Record<string, unknown>> = TABLES[table].fields;
    const taken = [...Rec.keys(fields), ...(LEFT[table] ?? [])];
    expect(taken.sort()).toEqual([...golden.columns[table]].sort());
  });
});

const { photos: stored, layer: elsewhere } = outside();
const photo = 'ada/1765368000000-0a1b2c.jpg';

/** The whole of Gloups, with one of them brought in. A model or a store asked anything fails the test. */
const broughtIn = <A, E, R>(rows: PersonRows, test: (receipts: Effect.Success<ReturnType<typeof bring>>) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const histories = yield* historiesOf(rows);
    return yield* Effect.flatMap(bring(histories, 'import'), test);
  }).pipe(
    Effect.provide(
      GloupsApi.layerClientInProcess.pipe(
        Layer.provide([
          Layer.succeed(Session, (effect) =>
            Effect.provideService(effect, CurrentPerson, { personId: PersonId.make(String(rows.user['id'])) }),
          ),
          Layer.succeed(Throttle, (effect) => effect),
        ]),
        Layer.provideMerge(Gloups.layer(GloupsHandlers)),
        Layer.provide([Domain.InMemory, model(), elsewhere]),
      ),
    ),
  );

/** What a view shows, once there is something to show. */
const seen = <A, E, R>(view: Effect.Effect<A, E, R>) => Effect.flatMap(view, Effect.fromNullishOr);

type Test<A, E, R> = Parameters<typeof broughtIn<A, E, R>>[1];
const brought = <A, E, R>(person: string, test: Test<A, E, R>) => broughtIn(rowsOf(person), test);

const figuresOf = ({ kcalHigh: _high, kcalLow: _low, ...figures }: Readonly<Record<string, unknown>>) =>
  Struct.pick(figures as Record<string, unknown>, [
    'id', 'mealType', 'source', 'title', 'hasPhoto', 'totalKcal', 'proteinG', 'carbG', 'fatG', 'fiberG', 'alcoholG',
    'model', 'scale', 'scaleFactor', 'eatenShare',
  ]);

/** An old meal with the macros of its lines: a scanned drink held its ethanol on its line alone. */
const addedUp = <Meal extends { readonly items: readonly Portion[] }>(meal: Meal) => {
  const { kcalHigh: _high, kcalLow: _low, totalKcal: _kcal, ...macros } = totalsOf({
    items: Arr.map(meal.items, (portion) => ({ portion })),
    spread: 0,
  });
  return { ...meal, ...macros };
};

describe.each([kept.ada, kept.bob] as const)('%s, brought in', (person) => {
  const old = golden.people[person];

  it.live('exports the file the old server gave', () =>
    brought(person, (atLeast) =>
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const account = yield* api.ExportAccount({}, { atLeast });
        const months = yield* Effect.forEach(account.months, (month) => api.ExportMonth({ month }, { atLeast }), {
          concurrency: 1,
        });
        const exchanges = yield* api.ExportCoach.entries({}, { atLeast }).pipe(Stream.runCollect);
        const file = assembleExport({
          // The accounts of the test all have an address and two ways in: the sign-in library's own rows say them.
          account: { ...account, account: { ...account.account, email: old.export.account.email, signInWith: old.export.account.signInWith } },
          months,
          exchanges,
          createdAt: Date.parse(old.export.account.createdAt),
          exportedAt: Date.parse(old.export.exportedAt),
        });
        expect<unknown>(file).toEqual({
          ...old.export,
          meals: Arr.map(old.export.meals, addedUp),
          // What an older version left out is written out, as the old app read it.
          plannedMeals: Arr.map(old.export.plannedMeals, (plan) => ({
            ...plan,
            ingredients: Arr.map(plan.ingredients, (one) => ({ quantity: null, alternative: null, ...one })),
          })),
          favorites: Arr.map(old.export.favorites, (favorite) => ({
            ...favorite,
            items: Arr.map(favorite.items, (item) => ({ grams: null, hidden: false, fiberG: 0, alcoholG: 0, ...item })),
          })),
        });
      }),
    ),
  );

  it.live('has the same days', () =>
    brought(person, (atLeast) =>
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const days = yield* Day;
        const body = yield* seen(api.BodySheet.get(PersonId.make(person), { atLeast }));
        yield* Effect.forEach(
          kept.dates,
          (date) =>
            Effect.gen(function* () {
              const day = yield* days.get(dayOf(PersonId.make(person), date));
              const { adjustment, meals, planned, ...figures } = daySummary({ date, day, body, now });
              const { adjustment: oldVerdict, meals: shown, planned: oldPlans, ...oldFigures } = old.days[
                date as '2026-12-10'
              ];
              const oldMeals = Arr.map(shown, addedUp);
              expect(figures).toEqual({ ...oldFigures, alcoholG: Num.sumAll(Arr.map(oldMeals, ({ alcoholG }) => alcoholG)) });
              expect(adjustment).toEqual(oldVerdict === null ? null : Struct.omit(oldVerdict, ['id']));
              expect(Arr.map(planned, ({ title }) => title)).toEqual(Arr.map(oldPlans, ({ title }) => title));
              expect(Arr.map(meals, figuresOf)).toEqual(Arr.map(oldMeals, figuresOf));
              for (const [meal, was] of Arr.zip(meals, oldMeals)) {
                expect(meal.eatenAt).toBe(Date.parse(was.eatenAt));
                expect(Math.abs(meal.kcalLow - was.kcalLow)).toBeLessThanOrEqual(1);
                expect(Math.abs(meal.kcalHigh - was.kcalHigh)).toBeLessThanOrEqual(1);
                // The old server left the alternatives of a rescaled meal behind: they follow it now.
                const left = meal.eatenShare === 1 && meal.scaleFactor === 1 ? [] : (['alternatives'] as const);
                expect(
                  Arr.map(meal.items, (item) => ({ ...Struct.omit(item, ['id', ...left]), unscaled: undefined })),
                ).toEqual(Arr.map(was.items, Struct.omit(['id', 'photoId', ...left])));
              }
            }),
          { concurrency: 1, discard: true },
        );
      }),
    ),
  );
});

describe('ada, brought in', () => {
  it.live('keeps her account, her reviews and what is left of her allowance', () =>
    brought(ada, (atLeast) =>
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const me = yield* seen(api.Me.get(ada, { atLeast }));
        expect(me.plan).toEqual({ paid: false, paidUntil: null, saidAt: Date.parse('2026-11-30T00:00:30.000Z') });
        expect(analysesState(me, now)).toEqual({ used: 2, limit: 3, remaining: 1 });
        expect(questionsState(me, now)).toEqual({ used: 4, limit: 10, remaining: 6 });

        const body = yield* seen(api.BodySheet.get(ada, { atLeast }));
        expect(body).toMatchObject({
          startedAt: Date.parse('2026-10-02T06:12:13.456Z'),
          reviewAfter: Date.parse('2026-12-20T09:00:00.000Z'),
          adjustKcal: -100,
          deleted: [Date.parse('2026-11-02T07:00:00.000Z'), Date.parse('2026-11-25T07:00:00.000Z')],
        });
        expect(Arr.map(body.reviews, ({ acknowledged, at, undoneAt }) => ({ acknowledged, at, undoneAt }))).toEqual([
          { at: Date.parse('2026-11-06T09:00:00.000Z'), acknowledged: true, undoneAt: Date.parse('2026-11-08T10:00:00.000Z') },
          { at: Date.parse('2026-11-21T09:00:00.000Z'), acknowledged: true, undoneAt: null },
          { at: Date.parse('2026-12-06T09:00:00.000Z'), acknowledged: false, undoneAt: null },
        ]);
      }),
    ),
  );

  it.live('keeps her kitchen', () =>
    brought(ada, (atLeast) =>
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const { items } = yield* seen(api.ShoppingSheet.get(ada, { atLeast }));
        const shown = Arr.map(items, ({ alternative, batchId, checked, id, name, plannedFor, quantity, usedFor }) => ({
          id,
          name,
          quantity,
          checked,
          alternative,
          batchId,
          plannedDate: plannedFor?.date ?? null,
          usedFor: usedFor ?? plannedFor?.title ?? null,
        }));
        expect(shown).toEqual(Arr.map(golden.people.ada.shopping, Struct.omit(['plannedMealId'])));

        const { favorites } = yield* seen(api.FavoriteList.get(ada, { atLeast }));
        expect(Arr.map(byUse(favorites), ({ id, uses }) => [id, uses])).toEqual([['fav-1', 3], ['fav-2', 0]]);
        expect(favorites).toMatchObject([{ sourceMealId: 'gone' }, { sourceMealId: 'photo', sourceItemId: 'photo.1' }]);

        const cooking = yield* seen(api.CookingSheet.get(ada, { atLeast }));
        const recipe = { why: 'Doux et complet.', mealType: 'lunch' };
        expect(currentAt({ cooking, now })).toMatchObject({
          id: 'b-2',
          cookDate: '2026-12-09',
          people: 2,
          inBox: true,
          slots: [{ date: '2026-12-10' }, { date: '2026-12-11' }, { date: '2026-12-12' }],
          recipes: [recipe],
        });
        expect(draftAt({ cooking, now })).toMatchObject({
          id: 'b-3',
          draftedAt: Date.parse('2026-12-10T14:00:00.000Z'),
          slots: [
            { date: '2026-12-10', mealType: 'dinner' },
            { date: '2026-12-11', mealType: 'dinner' },
          ],
        });
      }),
    ),
  );

  it.live('keeps what she said to the coach, and what became of it', () =>
    brought(ada, (atLeast) =>
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const { lever, turns } = yield* seen(api.Conversation.get(ada, { atLeast }));
        expect(lever).toEqual(golden.people.ada.lever);
        const [tomorrow, unanswered, tonight] = turns;
        expect(tomorrow).toMatchObject({ question: 'Et demain ?', status: 'answered', text: 'Des lentilles.', meals: [] });
        expect(unanswered).toMatchObject({ question: 'Allô ?', status: 'failed', text: '' });
        expect(tonight).toMatchObject({
          id: 'ada.q-1',
          askedAt: Date.parse('2026-12-09T17:00:00.000Z'),
          meals: [
            { id: 'taken-back', action: 'logged', undone: true },
            { id: 'evening', action: 'fixed', undone: false },
            { id: 'plate', action: 'logged', undone: false },
          ],
          plate: { title: 'Ton dîner', mealId: 'plate', day: 'ada.2026-12-09' },
        });

        // The next question is free to come.
        yield* api.AskCoach({ turn: 'ada.next' as never, message: 'Et ensuite ?', language: 'fr' });
      }),
    ),
  );

  it.live('keeps what she taught the estimates', () =>
    brought(ada, (atLeast) =>
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const { corrections, fixes, meals } = yield* seen(api.Habits.get(ada, { atLeast }));
        expect(Arr.map(corrections, ({ text }) => text)).toEqual([
          'Le pain était complet.',
          'Sans sucre.',
          'Toujours du lait entier.',
        ]);
        expect(fixes).toEqual([
          { name: 'Riz', unit: 'g', saidQuantity: 200, realQuantity: 120, at: Date.parse('2026-12-09T12:00:00.000Z') },
          { name: 'Crème', unit: 'g', saidQuantity: 30, realQuantity: 0, at: Date.parse('2026-11-15T12:00:00.000Z') },
        ]);
        expect(Arr.map(meals, ({ id }) => id)).toEqual(['photo', 'plate', 'evening', 'beer', 'late', 'water', 'old']);
      }),
    ),
  );

  it.live('keeps her photos, under the names they have', () =>
    brought(ada, () =>
      Effect.gen(function* () {
        const days = yield* Day;
        const { meals } = yield* days.get(dayOf(ada, '2026-12-10'));
        expect(meals).toMatchObject([
          { photos: [photo, 'ada/1765368100000-0a1b2c.jpg'], nextLine: 3, items: [{ id: 'photo.0' }, { id: 'photo.1' }, { id: 'photo.2' }] },
        ]);

        // No policy woke for the meals that are gone. For this one it does.
        stored.add(photo);
        const api = yield* GloupsApi.Client;
        yield* api.RemoveMeal({ day: dayOf(ada, '2026-12-10'), mealId: 'photo' });
        yield* Effect.sync(() => stored.has(photo)).pipe(Effect.repeat({ while: (there) => there }), Effect.timeout('5 seconds'));
      }),
    ),
  );

  it.live('goes on from there', () =>
    brought(ada, () =>
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const day = dayOf(ada, '2026-12-10');
        // Half of it was left. All eaten after all, it counts twice as much, and the plate is still the smaller one.
        const days = yield* Day;
        const butter = (kcal: number) => ({ alternatives: [{ name: 'Beurre', kcal }] });
        const before = yield* days.get(day);
        expect(before.meals).toMatchObject([{ items: [{}, butter(156), {}] }]);
        yield* api.SetEatenShare({ day, mealId: 'photo', share: 'all' });
        const { meals, plans } = yield* days.get(day);
        expect(meals).toMatchObject([
          { eatenShare: 1, scaleFactor: 1.42, items: [{ portion: { quantity: 300 } }, butter(312), {}] },
        ]);
        expect(Arr.map(plans, ({ doneMealId, mealType }) => [mealType, doneMealId])).toEqual([
          ['lunch', 'photo'],
          ['dinner', null],
        ]);

        // On the plate as it was read, the other food counts what the model gave it, as it did on the old server.
        yield* api.RescaleMeal({ day, mealId: 'photo', size: 'asIs' });
        yield* api.SwapMealItem({ day, mealId: 'photo', itemId: 'photo.1', name: 'Beurre' });
        const swapped = yield* days.get(day);
        expect(swapped.meals).toMatchObject([{ items: [{}, { name: 'Beurre', portion: { kcal: 220 } }, {}] }]);
      }),
    ),
  );

  it.live('can still eat what she planned, once the meal it had become is gone', () =>
    brought(ada, () =>
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const day = dayOf(ada, '2026-12-08');
        const eatenAt = Date.parse('2026-12-08T11:30:00.000Z');
        const [plan] = (yield* (yield* Day).get(day)).plans;
        const dish = { title: plan?.title ?? '', batchId: plan?.batchId ?? null };
        yield* api.EatPlanned({ from: day, to: day, mealId: 'again', eatenAt, mealType: 'lunch', dish });
        const days = yield* Day;
        const eaten = yield* days.get(day);
        expect(eaten).toMatchObject({
          meals: [{ id: 'again', title: 'Soupe' }],
          plans: [{ mealType: 'lunch', doneMealId: 'again' }],
        });
      }),
    ),
  );

  it.live('is the same person when she is brought in twice, and refuses another', () =>
    brought(ada, (receipts) =>
      Effect.gen(function* () {
        const histories = yield* historiesOf(rowsOf(ada));
        const again = yield* bring(histories, 'import');
        expect(again).toEqual(receipts);
        const refusal = yield* Effect.flip(bring(histories, 'another'));
        expect(refusal._tag).toBe('UnexpectedVersion');
      }),
    ),
  );

  it.live('has each of her days on the shelf an erasure reads', () =>
    brought(ada, (atLeast) =>
      Effect.gen(function* () {
        const histories = yield* historiesOf(rowsOf(ada));
        const api = yield* GloupsApi.Client;
        const { months } = yield* seen(api.Shelf.get(ada, { atLeast }));
        const days = Arr.filter(histories, ({ aggregate }) => aggregate === 'Day');
        expect(new Set(months)).toEqual(new Set(Arr.map(days, ({ id }) => Str.slice('ada.'.length, -3)(id))));
      }),
    ),
  );
});

const noonOn = (date: string) => `${date}T12:00:00.000Z`;

describe('someone else, brought in', () => {
  it.live('has yet to read a verdict, though the next one was undone', () => {
    const rows = rowsOf(ada);
    const [review] = rows.budgetAdjustment;
    const undone = noonOn('2026-11-21');
    const verdicts = [
      { ...review, id: 'moved', createdAt: noonOn('2026-11-20'), deltaKcal: -150, acknowledgedAt: undone, undoneAt: undone },
      { ...review, id: 'held', createdAt: noonOn('2026-11-06'), deltaKcal: 0, verdict: 'held', acknowledgedAt: null, undoneAt: null },
    ];
    return broughtIn({ ...rows, user: { ...rows.user, budgetAdjustKcal: 0 }, budgetAdjustment: verdicts }, (atLeast) =>
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const body = yield* seen(api.BodySheet.get(ada, { atLeast }));
        expect(body.adjustKcal).toBe(0);
        expect(body.reviews).toMatchObject([
          { verdict: 'held', acknowledged: false, undoneAt: null },
          { verdict: 'adjusted', acknowledged: true, undoneAt: Date.parse(undone) },
        ]);
      }),
    );
  });

  it.live('has as many latest meals, whatever they put right since', () => {
    const rows = rowsOf(ada);
    const [meal] = Arr.filter(rows.meal, ({ id }) => id === 'late');
    const [food] = Arr.filter(rows.mealItem, ({ mealId }) => mealId === 'late');
    const meals = Arr.makeBy(120, (place) => {
      const eatenAt = noonOn(addDays('2026-08-01', place));
      return { ...meal, id: `m-${place}`, eatenAt, createdAt: eatenAt };
    });
    const lines = Arr.map(meals, ({ id }) => ({ ...food, id: `${id}-1`, mealId: id }));
    return broughtIn({ ...rows, meal: meals, mealItem: lines, mealPhoto: [], coachMessage: [] }, (atLeast) =>
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const habits = yield* seen(api.Habits.get(ada, { atLeast }));
        expect(habits.meals.length).toBe(120);
        expect(habits.fixes.length).toBe(2);
        expect(habits.corrections.length).toBe(3);
      }),
    );
  });
});

describe('the events', () => {
  it.effect('are the same in whatever order the rows come', () =>
    Effect.gen(function* () {
      const kept = rowsOf(ada);
      // A food added once another was taken out took the place of the last one.
      const rows = { ...kept, mealItem: changed({ rows: kept.mealItem, id: 'photo-3', position: 1 }) };
      const { user, ...tables } = rows;
      const histories = yield* historiesOf({ user, ...Rec.map(tables, Arr.reverse) });
      const same = yield* historiesOf(rows);
      const byId = Order.mapInput(Order.String, ({ aggregate, id }: (typeof same)[number]) => `${aggregate}/${id}`);
      expect(Arr.sort(histories, byId)).toEqual(Arr.sort(same, byId));
    }),
  );

  it.effect('come in time order, none from after what was read', () =>
    Effect.gen(function* () {
      const histories = yield* historiesOf(rowsOf(ada));
      for (const { events } of histories) {
        const times = Arr.map(events, ({ at }) => DateTime.toEpochMillis(at));
        expect(times).toEqual(Arr.sort(times, Order.Number));
        expect(Arr.every(times, (at) => at <= now)).toBe(true);
      }
    }),
  );

  it.effect('of an account alone are its kitchen, and where its journey starts', () =>
    Effect.gen(function* () {
      const histories = yield* historiesOf(rowsOf(kept.bob));
      expect(Arr.map(histories, ({ aggregate, events }) => [aggregate, Arr.map(events, ({ event }) => event._tag)])).toEqual([
        ['Account', ['KitchenSet']],
        ['Body', ['HealthSynced']],
      ]);
      expect(histories[1]?.events[0]?.at).toEqual(utc('2026-12-01T08:00:00.000Z'));
    }),
  );

  it.effect('give a plan its end, or none for one granted by hand', () =>
    Effect.gen(function* () {
      const rows = rowsOf(ada);
      const user = { ...rows.user, tier: 'paid' };
      const planOf = (changes: Partial<typeof rows>) =>
        Effect.map(historiesOf({ ...rows, user, ...changes }), ([account]) =>
          Arr.flatMap(account?.aggregate === 'Account' ? account.events : [], ({ at, event }) => (event._tag === 'PlanStarted' ? [{ at, event }] : [])),
        );
      const [paid] = yield* planOf({
        subscription: Arr.map(rows.subscription, (row) => ({ ...row, status: 'plus', lastEventAt: null })),
      });
      expect(paid).toMatchObject({
        event: { product: 'plus', paidUntil: Date.parse('2026-11-30T00:00:00.000Z'), saidAt: 0 },
        at: utc('2026-11-30T00:01:00.000Z'),
      });
      const [granted] = yield* planOf({ subscription: [] });
      expect(granted).toMatchObject({ event: { product: 'unknown', paidUntil: null, saidAt: 0 } });
    }),
  );
});

it.effect('a range keeps its width to the calorie, however sure the model was', () =>
  Effect.gen(function* () {
    const rows = rowsOf(ada);
    const [plate] = Arr.filter(rows.meal, ({ id }) => id === 'late');
    const [food] = Arr.filter(rows.mealItem, ({ mealId }) => mealId === 'late');
    const estimates = Arr.flatMap([0, 0.05, 0.15, 0.3, 0.6, 1.2], (uncertainty) =>
      Arr.map(Arr.range(1, 400), (place) => {
        const totalKcal = place * 7;
        const width = Math.round(totalKcal * uncertainty);
        return {
          ...plate,
          id: `${uncertainty}/${place}`,
          totalKcal,
          kcalLow: Math.max(0, totalKcal - width),
          kcalHigh: totalKcal + width,
        };
      }),
    );
    const histories = yield* historiesOf({
      ...rows,
      meal: estimates,
      mealItem: Arr.map(estimates, ({ id, totalKcal }) => ({ ...food, id: `${id}-1`, mealId: id, kcal: totalKcal })),
      mealPhoto: [],
      coachMessage: [],
    });
    const meals = Arr.flatMap(histories, (one) =>
      one.aggregate === 'Day'
        ? Arr.flatMap(one.events, ({ event }) => (event._tag === 'MealLogged' && event.meal.eatenAt > 0 ? [event.meal] : []))
        : [],
    );
    expect(meals.length).toBe(estimates.length);
    const ranges = new Map(Arr.map(meals, (meal) => [meal.id, totalsOf(meal)] as const));
    const off = Arr.filter(estimates, ({ id, kcalHigh, kcalLow }) => {
      const range = ranges.get(id);
      return range === undefined || Math.abs(range.kcalLow - kcalLow) > 1 || Math.abs(range.kcalHigh - kcalHigh) > 1;
    });
    expect(off).toEqual([]);
  }),
);

describe('a row that does not fit', () => {
  it.each([
    ['a word the model does not have', 'meal photo', (rows) => ({ meal: changed({ rows: rows.meal, id: 'photo', mealType: 'brunch' }) })],
    ['a meal nobody finished reading', 'meal photo', (rows) => ({ meal: changed({ rows: rows.meal, id: 'photo', status: 'pending' }) })],
    ['a share of nothing', 'meal photo', (rows) => ({ meal: changed({ rows: rows.meal, id: 'photo', eatenShare: 0 }) })],
    ['a meal that is not the sum of its lines', 'meal photo', (rows) => ({ meal: changed({ rows: rows.meal, id: 'photo', totalKcal: 731 }) })],
    ['a meal with more protein than its lines', 'meal photo', (rows) => ({ meal: changed({ rows: rows.meal, id: 'photo', proteinG: 99 }) })],
    ['a meal with less ethanol than its lines, that was not scanned', 'meal beer', (rows) => ({ meal: changed({ rows: rows.meal, id: 'beer', source: 'manual' }) })],
    ['a scanned drink with some other ethanol', 'meal beer', (rows) => ({ meal: changed({ rows: rows.meal, id: 'beer', alcoholG: 3 }) })],
    ['a meal without a line', 'meal water', (rows) => ({ mealItem: Arr.filter(rows.mealItem, ({ id }) => id !== 'water-1') })],
    ['a line of no meal', 'mealItem stray', (rows) => ({ mealItem: [...rows.mealItem, { ...rows.mealItem[0], id: 'stray', mealId: 'none' }] })],
    ["someone else's photo", 'mealPhoto p-1', (rows) => ({ mealPhoto: changed({ rows: rows.mealPhoto, id: 'p-1', key: 'bob/1.jpg' }) })],
    ["someone else's meal", 'meal photo', (rows) => ({ meal: changed({ rows: rows.meal, id: 'photo', userId: 'bob' }) })],
    ['a missing column', 'hungerDay h-1', (rows) => ({ hungerDay: changed({ rows: rows.hungerDay, id: 'h-1', level: undefined }) })],
    ['a hunger out of the three', 'hungerDay h-1', (rows) => ({ hungerDay: changed({ rows: rows.hungerDay, id: 'h-1', level: 3 }) })],
    ['a day that is none', 'fastedMoment m-1', (rows) => ({ fastedMoment: changed({ rows: rows.fastedMoment, id: 'm-1', date: 'soon' }) })],
    ['steps someone typed', 'activityDay ada/2026-12-09T00:00:00.000Z', (rows) => ({ activityDay: Arr.map(rows.activityDay, (row, at) => (at === 0 ? { ...row, source: 'manual' } : row)) })],
    ['a synced reading she deleted', 'weightEntry w-2', (rows) => ({ weightEntry: changed({ rows: rows.weightEntry, id: 'w-2', source: 'health' }) })],
    ['an unknown clock', 'profile ada', (rows) => ({ profile: Arr.map(rows.profile, (row) => ({ ...row, timeZone: 'Moon/Base' })) })],
    ['a correction out of bounds', 'user ada', (rows) => ({ user: { ...rows.user, budgetAdjustKcal: 700 } })],
    ['a correction no review made', 'user ada', (rows) => ({ user: { ...rows.user, reviewAfter: null }, budgetAdjustment: [] })],
    ['ingredients of another shape', 'plannedMeal pl-1', (rows) => ({ plannedMeal: changed({ rows: rows.plannedMeal, id: 'pl-1', ingredients: ['Riz'] }) })],
    ['a session of another shape', 'batchCook b-2', (rows) => ({ batchCook: changed({ rows: rows.batchCook, id: 'b-2', plan: {} }) })],
    ['a favourite that is not the sum of its foods', 'favorite fav-1', (rows) => ({ favorite: changed({ rows: rows.favorite, id: 'fav-1', totalKcal: 81 }) })],
    ['a line to buy for a plan that is not there', 'shoppingItem s-1', (rows) => ({ shoppingItem: changed({ rows: rows.shoppingItem, id: 's-1', plannedMealId: 'none' }) })],
    ['an answer to nothing', 'coachMessage q-2', (rows) => ({ coachMessage: Arr.filter(rows.coachMessage, ({ id }) => id !== 'q-1') })],
    ['a question whose name no turn can have', 'coachMessage q/1', (rows) => ({ coachMessage: Arr.map(rows.coachMessage, (row) => (row['id'] === 'q-1' ? { ...row, id: 'q/1' } : row)) })],
  ] satisfies ReadonlyArray<readonly [string, string, Parameters<typeof refused>[0]]>)(
    'is told by its table and its name alone: %s',
    (_, name, change) => {
      expect(refused(change)).toEqual([name]);
    },
  );

  it('comes with every other one of the first round', () => {
    expect(
      refused((rows) => ({
        meal: changed({ rows: rows.meal, id: 'late', source: 'rumour' }),
        coachLever: changed({ rows: rows.coachLever, id: 'l-1', kind: 'sleep' }),
      })),
    ).toEqual(['meal late', 'coachLever l-1']);
  });
});
