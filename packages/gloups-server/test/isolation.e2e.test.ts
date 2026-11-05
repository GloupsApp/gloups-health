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
  let db: Database;

  let alice = { token: '', userId: '', mealId: '' };
  let mallory = { token: '', userId: '' };

  beforeAll(async () => {
    app = await startTestApi(stubWith(estimation));
    db = app.db;

    const sign = async (installationId: string) => {
      const response = await request(app.url).post('/auth/anonymous').send({ installationId });
      return { token: response.body.accessToken as string, userId: response.body.userId as string };
    };

    alice = { ...(await sign('test-iso-alice')), mealId: '' };
    mallory = await sign('test-iso-mallory');

    await request(app.url).put('/profile').set('Authorization', `Bearer ${alice.token}`).send({
      sex: 'female',
      birthYear: 1990,
      heightCm: 168,
      weightKg: 62,
      activityLevel: 'moderate',
      goal: 'maintain',
      rateKgPerWeek: 0,
    });

    const meal = await request(app.url)
      .post('/analysis/text')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ text: 'une salade de chevre chaud', eatenAt: '2026-09-14T12:30:00.000Z' });
    alice.mealId = meal.body.meal.id;

    await request(app.url)
      .post('/health/weight')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ kg: 62, measuredAt: '2026-09-14T07:00:00.000Z' });

    await request(app.url)
      .post('/coach/messages')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ text: 'ma question privee' })
      .catch(() => undefined);
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.installationId, 'test-iso-%')));
      await Effect.runPromise(db.delete(tables.analysisCache));
    });
  });

  const asMallory = () => ({ Authorization: `Bearer ${mallory.token}` });

  it('cannot read a meal that is not theirs', async () => {
    await request(app.url).get(`/meals/${alice.mealId}`).set(asMallory()).expect(404);
  });

  it('cannot rename a meal that is not theirs', async () => {
    await request(app.url).patch(`/meals/${alice.mealId}`).set(asMallory()).send({ title: 'volé' }).expect(404);

    const meal = await Effect.runPromise(
      Effect.map(db.query.meal.findFirst({ where: { id: alice.mealId } }), requireRow),
    );
    expect(meal.title).toBe('Salade de chèvre chaud');
  });

  it('cannot correct a meal that is not theirs', async () => {
    await request(app.url)
      .post(`/meals/${alice.mealId}/correct`)
      .set(asMallory())
      .send({ text: 'beaucoup plus gros' })
      .expect(404);
  });

  it('cannot delete a meal that is not theirs', async () => {
    await request(app.url).delete(`/meals/${alice.mealId}`).set(asMallory()).expect(404);
    expect(
      await Effect.runPromise(
        Effect.map(db.query.meal.findFirst({ where: { id: alice.mealId } }), (row) => row ?? null),
      ),
    ).not.toBeNull();
  });

  it('sees an empty day rather than someone else meals', async () => {
    const response = await request(app.url).get('/days/2026-09-14').set(asMallory()).expect(200);

    expect(response.body.meals).toEqual([]);
    expect(response.body.consumedKcal).toBe(0);
  });

  it('sees no weight history but their own', async () => {
    const response = await request(app.url).get('/health/weight?days=365').set(asMallory()).expect(200);

    expect(response.body).toEqual({ weights: [] });
  });

  it('sees no coach history but their own', async () => {
    const response = await request(app.url).get('/coach/messages').set(asMallory()).expect(200);

    expect(response.body.messages).toEqual([]);
  });

  it('sees their own profile and quotas, not someone else', async () => {
    const response = await request(app.url).get('/me').set(asMallory()).expect(200);
    expect(response.body.profile).toBeNull();
  });

  it('sees empty progress rather than someone else trend', async () => {
    const response = await request(app.url).get('/progress').set(asMallory()).expect(200);

    expect(response.body.month.some((day: { logged: boolean }) => day.logged)).toBe(false);
    expect(response.body.weights).toEqual([]);
    expect(response.body.trend).toBeNull();
  });

  it('cannot make themselves a paying user through the webhook without the secret', async () => {
    // With no secret configured the webhook is open by design in development,
    // so this asserts the identity check rather than the signature one.
    const response = await request(app.url)
      .post('/billing/webhook')
      .send({ event: { type: 'INITIAL_PURCHASE', app_user_id: 'someone-who-does-not-exist' } })
      .expect(200);

    expect(response.body.handled).toBe(false);
  });

  it('refuses an unsigned webhook when it runs in production', async () => {
    const production = await startTestApi(undefined, { NODE_ENV: 'production' });
    try {
      await request(production.url)
        .post('/billing/webhook')
        .send({ event: { type: 'INITIAL_PURCHASE', app_user_id: mallory.userId } })
        .expect(401);

      const user = await Effect.runPromise(
        Effect.map(db.query.user.findFirst({ where: { id: mallory.userId } }), requireRow),
      );
      expect(user.tier).toBe('free');
    } finally {
      await production.close();
    }
  });

  it('refuses a forged token', async () => {
    await request(app.url).get('/me').set({ Authorization: 'Bearer not.a.real.token' }).expect(401);
  });
});

function stubWith(estimation: Estimation): AgentStub {
  const stub = new AgentStub();
  stub.next = estimation;
  return stub;
}
