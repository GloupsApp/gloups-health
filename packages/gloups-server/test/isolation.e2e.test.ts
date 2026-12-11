import { requireRow } from './fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Estimation } from '@gloups/contracts';
import type { Database } from '../src/db/database';
import { AgentStub } from './agent-stub';
import { signInAs } from './sign-in';

const estimation: Estimation = {
  title: 'Salade de chèvre chaud',
  mealType: 'lunch',
  items: [
    {
      name: 'Salade',
      quantity: 200,
      unit: 'g',
      grams: 200,
      ciqualCode: null,
      hidden: false,
      kcal: 320,
      proteinG: 12,
      carbG: 18,
      fatG: 22,
      fiberG: 1.2,
      alcoholG: 0,
      alternatives: [],
      confidence: 0.6,
    },
  ],
  uncertainty: 0.15,
  notFood: false,
  scale: '',
};

/**
 * One person must never reach another's data through any route, and the answer
 * must be "not found" rather than "forbidden": confirming a resource exists is
 * already a leak.
 */
describe('tenant isolation', () => {
  let app: TestApi;
  let db: Database['Service'];

  let alice = { token: '', userId: '', mealId: '' };
  let mallory = { token: '', userId: '' };

  beforeAll(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        app = yield* Effect.promise(() => startTestApi(stubWith(estimation)));
        db = app.db;

        const sign = Effect.fnUntraced(function* (label: string) {
          const response = yield* Effect.promise(() => signInAs(app.url, label));
          return { token: response.body.accessToken as string, userId: response.body.userId as string };
        });

        const aliceSignedIn = yield* sign('test-iso-alice');
        alice = { ...aliceSignedIn, mealId: '' };
        mallory = yield* sign('test-iso-mallory');

        yield* Effect.promise(() =>
          request(app.url).put('/profile').set('Authorization', `Bearer ${alice.token}`).send({
            sex: 'female',
            birthYear: 1990,
            heightCm: 168,
            weightKg: 62,
            activityLevel: 'moderate',
            goal: 'maintain',
            rateKgPerWeek: 0,
          }),
        );

        const meal = yield* Effect.promise(() =>
          request(app.url)
            .post('/analysis/text')
            .set('Authorization', `Bearer ${alice.token}`)
            .send({ text: 'une salade de chevre chaud', eatenAt: '2026-09-14T12:30:00.000Z' }),
        );
        alice.mealId = meal.body.meal.id;

        yield* Effect.promise(() =>
          request(app.url)
            .post('/health/weight')
            .set('Authorization', `Bearer ${alice.token}`)
            .send({ kg: 62, measuredAt: '2026-09-14T07:00:00.000Z' }),
        );

        yield* Effect.promise(() =>
          request(app.url)
            .post('/coach/messages')
            .set('Authorization', `Bearer ${alice.token}`)
            .send({ text: 'ma question privee' })
            .catch(() => undefined),
        );
      }),
    ),
  );

  afterAll(() =>
    app?.close(() =>
      Effect.runPromise(
        Effect.gen(function* () {
          yield* db.delete(tables.user).where(like(tables.user.email, 'test-iso-%'));
          yield* db.delete(tables.analysisCache);
        }),
      ),
    ),
  );

  const asMallory = () => ({ Authorization: `Bearer ${mallory.token}` });

  it('cannot read a meal that is not theirs', () =>
    request(app.url).get(`/meals/${alice.mealId}`).set(asMallory()).expect(404));

  it('cannot rename a meal that is not theirs', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* Effect.promise(() =>
          request(app.url).patch(`/meals/${alice.mealId}`).set(asMallory()).send({ title: 'volé' }).expect(404),
        );

        const meal = yield* db.query.meal.findFirst({ where: { id: alice.mealId } }).pipe(Effect.map(requireRow));
        expect(meal.title).toBe('Salade de chèvre chaud');
      }),
    ));

  it('cannot correct a meal that is not theirs', () =>
    request(app.url)
      .post(`/meals/${alice.mealId}/correct`)
      .set(asMallory())
      .send({ text: 'beaucoup plus gros' })
      .expect(404));

  it('cannot delete a meal that is not theirs', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* Effect.promise(() => request(app.url).delete(`/meals/${alice.mealId}`).set(asMallory()).expect(404));
        const kept = yield* db.query.meal
          .findFirst({ where: { id: alice.mealId } })
          .pipe(Effect.map((row) => row ?? null));
        expect(kept).not.toBeNull();
      }),
    ));

  it('sees an empty day rather than someone else meals', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* Effect.promise(() =>
          request(app.url).get('/days/2026-09-14').set(asMallory()).expect(200),
        );

        expect(response.body.meals).toEqual([]);
        expect(response.body.consumedKcal).toBe(0);
      }),
    ));

  it('sees no weight history but their own', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* Effect.promise(() =>
          request(app.url).get('/health/weight?days=365').set(asMallory()).expect(200),
        );

        expect(response.body).toEqual({ weights: [] });
      }),
    ));

  it('sees no coach history but their own', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* Effect.promise(() =>
          request(app.url).get('/coach/messages').set(asMallory()).expect(200),
        );

        expect(response.body.messages).toEqual([]);
      }),
    ));

  it('sees their own profile and quotas, not someone else', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* Effect.promise(() => request(app.url).get('/me').set(asMallory()).expect(200));
        expect(response.body.profile).toBeNull();
      }),
    ));

  it('sees empty progress rather than someone else trend', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* Effect.promise(() => request(app.url).get('/progress').set(asMallory()).expect(200));

        expect(response.body.month.some((day: { logged: boolean }) => day.logged)).toBe(false);
        expect(response.body.weights).toEqual([]);
        expect(response.body.trend).toBeNull();
      }),
    ));

  it('cannot make themselves a paying user through the webhook without the secret', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        // With no secret configured the webhook is open by design in development,
        // so this asserts the identity check rather than the signature one.
        const response = yield* Effect.promise(() =>
          request(app.url)
            .post('/billing/webhook')
            .send({ event: { type: 'INITIAL_PURCHASE', app_user_id: 'someone-who-does-not-exist' } })
            .expect(200),
        );

        expect(response.body.handled).toBe(false);
      }),
    ));

  it('refuses an unsigned webhook when it runs in production', () =>
    Effect.runPromise(
      Effect.acquireUseRelease(
        Effect.promise(() => startTestApi(undefined, { NODE_ENV: 'production' })),
        (production) =>
          Effect.gen(function* () {
            yield* Effect.promise(() =>
              request(production.url)
                .post('/billing/webhook')
                .send({ event: { type: 'INITIAL_PURCHASE', app_user_id: mallory.userId } })
                .expect(401),
            );

            const user = yield* db.query.user.findFirst({ where: { id: mallory.userId } }).pipe(Effect.map(requireRow));
            expect(user.tier).toBe('free');
          }),
        (production) => Effect.promise(() => production.close()),
      ),
    ));

  it('refuses a forged token', () =>
    request(app.url).get('/me').set({ Authorization: 'Bearer not.a.real.token' }).expect(401));
});

function stubWith(estimation: Estimation): AgentStub {
  const stub = new AgentStub();
  stub.next = estimation;
  return stub;
}
