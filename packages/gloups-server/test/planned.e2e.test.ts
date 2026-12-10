import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';
import { dayKey } from '@gloups/contracts';
import { signInAs } from './sign-in';

describe('planned meals', () => {
  let app: TestApi;
  let db: Database['Service'];

  const today = dayKey(new Date(), 'Europe/Paris');

  beforeAll(async () => {
    app = await startTestApi();
    db = app.db;
  });

  /** A synthetic person of its own, with a profile, so no plan of another test shows. */
  async function freshUser(label: string) {
    const signIn = await signInAs(app.url, `test-planned-${label}`);
    const { accessToken, userId } = signIn.body;
    await Effect.runPromise(
      db.insert(tables.profile).values({
        userId,
        sex: 'male',
        birthYear: 1992,
        heightCm: 180,
        weightKg: 75,
        activityLevel: 'moderate',
        goal: 'lose',
        rateKgPerWeek: 0.5,
      }),
    );
    return accessToken;
  }

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-planned-%')));
    });
  });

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

  it('plans a meal, and the day carries it without counting it', async () => {
    const accessToken = await freshUser('carry');
    const planned = await plan(accessToken, {});
    expect(planned.status).toBe(201);
    expect(planned.body.ingredients).toEqual([{ name: 'Cabillaud', quantity: '2 filets', alternative: null }]);

    const day = await request(app.url).get(`/days/${today}`).set('authorization', `Bearer ${accessToken}`);
    expect(day.status).toBe(200);
    expect(day.body.planned).toHaveLength(1);
    expect(day.body.plannedKcal).toBe(512);
    expect(day.body.consumedKcal).toBe(0);
  });

  it('keeps one meal per slot', async () => {
    const accessToken = await freshUser('slot');
    expect((await plan(accessToken, {})).status).toBe(201);
    const second = await plan(accessToken, { title: 'Omelette, salade', totalKcal: 430 });
    expect(second.status).toBe(201);

    const list = await request(app.url)
      .get(`/planned?from=${today}&to=${today}`)
      .set('authorization', `Bearer ${accessToken}`);
    expect(list.body.planned).toHaveLength(1);
    expect(list.body.planned[0].title).toBe('Omelette, salade');
  });

  it('turns a plan into a meal once eaten, and stops planning it', async () => {
    const accessToken = await freshUser('eaten');
    expect((await plan(accessToken, { title: 'Omelette, salade', totalKcal: 430 })).status).toBe(201);
    const list = await request(app.url)
      .get(`/planned?from=${today}&to=${today}`)
      .set('authorization', `Bearer ${accessToken}`);
    const id = list.body.planned[0].id;

    const eat = () =>
      request(app.url).post(`/planned/${id}/eaten`).set('authorization', `Bearer ${accessToken}`);
    const [eaten, retry] = await Promise.all([eat(), eat()]);
    expect(eaten.status).toBe(201);
    expect(retry.status).toBe(201);
    expect(retry.body.id).toBe(eaten.body.id);
    expect(eaten.body.totalKcal).toBe(430);

    const day = await request(app.url).get(`/days/${today}`).set('authorization', `Bearer ${accessToken}`);
    expect(day.body.consumedKcal).toBe(430);
    expect(day.body.planned).toHaveLength(0);
    expect(day.body.plannedKcal).toBe(0);
  });
});
