import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { DateTime, Effect } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';
import { dayKey } from '@gloups/contracts';
import { signInAs } from './sign-in';

describe('planned meals', () => {
  let app: TestApi;
  let db: Database['Service'];

  const today = DateTime.nowUnsafe().pipe(DateTime.toDateUtc, dayKey('Europe/Paris'));

  beforeAll(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        app = yield* Effect.promise(() => startTestApi());
        db = app.db;
      }),
    ),
  );

  /** A synthetic person of its own, with a profile, so no plan of another test shows. */
  const freshUser = Effect.fnUntraced(function* (label: string) {
    const signIn = yield* Effect.promise(() => signInAs(app.url, `test-planned-${label}`));
    const { accessToken, userId } = signIn.body;
    yield* db.insert(tables.profile).values({
      userId,
      sex: 'male',
      birthYear: 1992,
      heightCm: 180,
      weightKg: 75,
      activityLevel: 'moderate',
      goal: 'lose',
      rateKgPerWeek: 0.5,
    });
    return accessToken;
  });

  afterAll(() =>
    app?.close(() =>
      Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-planned-%')).pipe(Effect.asVoid)),
    ),
  );

  const plan = (accessToken: string, body: Record<string, unknown>) =>
    request(app.url)
      .post('/planned')
      .set('authorization', `Bearer ${accessToken}`)
      .send({
        date: today,
        mealType: 'dinner',
        title: 'Cabillaud, riz, haricots',
        totalKcal: 512,
        proteinG: 38,
        carbG: 52,
        fatG: 11,
        fiberG: 9,
        minutes: 25,
        ingredients: [{ name: 'Cabillaud', quantity: '2 filets' }],
        ...body,
      });

  it('plans a meal, and the day carries it without counting it', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const accessToken = yield* freshUser('carry');
        const planned = yield* Effect.promise(() => plan(accessToken, {}));
        expect(planned.status).toBe(201);
        expect(planned.body.ingredients).toEqual([{ name: 'Cabillaud', quantity: '2 filets', alternative: null }]);

        const day = yield* Effect.promise(() =>
          request(app.url).get(`/days/${today}`).set('authorization', `Bearer ${accessToken}`),
        );
        expect(day.status).toBe(200);
        expect(day.body.planned).toHaveLength(1);
        expect(day.body.plannedKcal).toBe(512);
        expect(day.body.consumedKcal).toBe(0);
      }),
    ));

  it('keeps one meal per slot', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const accessToken = yield* freshUser('slot');
        expect((yield* Effect.promise(() => plan(accessToken, {}))).status).toBe(201);
        const second = yield* Effect.promise(() => plan(accessToken, { title: 'Omelette, salade', totalKcal: 430 }));
        expect(second.status).toBe(201);

        const list = yield* Effect.promise(() =>
          request(app.url).get(`/planned?from=${today}&to=${today}`).set('authorization', `Bearer ${accessToken}`),
        );
        expect(list.body.planned).toHaveLength(1);
        expect(list.body.planned[0].title).toBe('Omelette, salade');
      }),
    ));

  it('turns a plan into a meal once eaten, and stops planning it', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const accessToken = yield* freshUser('eaten');
        expect(
          (yield* Effect.promise(() => plan(accessToken, { title: 'Omelette, salade', totalKcal: 430 }))).status,
        ).toBe(201);
        const list = yield* Effect.promise(() =>
          request(app.url).get(`/planned?from=${today}&to=${today}`).set('authorization', `Bearer ${accessToken}`),
        );
        const id = list.body.planned[0].id;

        const eat = () => request(app.url).post(`/planned/${id}/eaten`).set('authorization', `Bearer ${accessToken}`);
        const [eaten, retry] = yield* Effect.promise(() => Promise.all([eat(), eat()]));
        expect(eaten.status).toBe(201);
        expect(retry.status).toBe(201);
        expect(retry.body.id).toBe(eaten.body.id);
        expect(eaten.body.totalKcal).toBe(430);

        const day = yield* Effect.promise(() =>
          request(app.url).get(`/days/${today}`).set('authorization', `Bearer ${accessToken}`),
        );
        expect(day.body.consumedKcal).toBe(430);
        expect(day.body.planned).toHaveLength(0);
        expect(day.body.plannedKcal).toBe(0);
      }),
    ));
});
