import { insertMealFixture } from './fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';
import { dayKey } from '@gloups/contracts';

describe('days', () => {
  let app: TestApi;
  let db: Database;
  let accessToken: string;
  let userId: string;

  beforeAll(async () => {
    app = await startTestApi();
    db = app.db;

    const signIn = await request(app.url).post('/auth/anonymous').send({ installationId: 'test-days-1' });
    accessToken = signIn.body.accessToken;
    userId = signIn.body.userId;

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
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.installationId, 'test-days-%')));
    });
  });

  it('returns an empty day with the profile budget', async () => {
    const response = await request(app.url)
      .get('/days/2026-09-09')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(response.body.budgetKcal).toBe(2101);
    expect(response.body.consumedKcal).toBe(0);
    expect(response.body.remainingKcal).toBe(2101);
    expect(response.body.meals).toEqual([]);
  });

  it('keeps the profile day when the watch saw less than it plans', async () => {
    await Effect.runPromise(
      db
        .insert(tables.activityDay)
        .values({ userId, date: new Date('2026-09-01T00:00:00.000Z'), activeKcal: 320, steps: 8400 }),
    );
    await insertMealFixture(
      db,
      {
        userId,
        eatenAt: new Date('2026-09-01T08:10:00.000Z'),
        mealType: 'breakfast',
        source: 'photo',
        status: 'analyzed',
        title: 'Porridge banane',
        totalKcal: 420,
        kcalLow: 380,
        kcalHigh: 470,
        proteinG: 12,
        carbG: 60,
        fatG: 14,
      },
      [
        {
          name: 'Porridge',
          quantity: 250,
          unit: 'g',
          grams: 250,
          hidden: false,
          kcal: 320,
          proteinG: 9,
          carbG: 48,
          fatG: 8,
          fiberG: 1.2,
          alcoholG: 0,
          alternatives: [],
          confidence: 0.7,
          position: 0,
        },
        {
          name: 'Banane',
          quantity: 1,
          unit: 'piece',
          grams: 0,
          hidden: false,
          kcal: 100,
          proteinG: 3,
          carbG: 12,
          fatG: 6,
          fiberG: 1.2,
          alcoholG: 0,
          alternatives: [],
          confidence: 0.8,
          position: 1,
        },
      ],
    );

    const response = await request(app.url)
      .get('/days/2026-09-01')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    // 320 moving is under what a moderate day plans, so neither 2101 + 320
    // nor anything lower: the watch only ever raises the day.
    expect(response.body.budgetKcal).toBe(2101);
    expect(response.body.objectiveSource).toBe('estimated');
    expect(response.body.activeKcal).toBe(0);
    expect(response.body.activeDoneKcal).toBe(320);
    expect(response.body.consumedKcal).toBe(420);
    expect(response.body.remainingKcal).toBe(1681);
    expect(response.body.meals).toHaveLength(1);
    expect(response.body.meals[0].items).toHaveLength(2);
    expect(response.body.meals[0].mealType).toBe('breakfast');
    expect(response.body.meals[0].items[0].name).toBe('Porridge');
  });

  it('leaves a pending meal out of the total but counts it as pending', async () => {
    await Effect.runPromise(
      db.insert(tables.meal).values({
        userId,
        eatenAt: new Date('2026-09-11T12:30:00.000Z'),
        mealType: 'lunch',
        source: 'photo',
        status: 'pending',
        title: 'Photo de 12h30',
      }),
    );

    const response = await request(app.url)
      .get('/days/2026-09-11')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(response.body.consumedKcal).toBe(0);
    expect(response.body.pendingCount).toBe(1);
    expect(response.body.meals).toHaveLength(1);
  });

  const day = 24 * 60 * 60 * 1000;

  /** An account of a given age, a profile asking for half a kilo a week, and four weeks on the books. */
  async function history(label: string, input: { ageDays: number; eatenKcal: number; kgPerDay: number }) {
    const signIn = await request(app.url)
      .post('/auth/anonymous')
      .send({ installationId: `test-days-adapt-${label}` });
    const now = Date.now();
    await Effect.runPromise(
      db
        .update(tables.user)
        .set({ createdAt: new Date(now - input.ageDays * day) })
        .where(eq(tables.user.id, signIn.body.userId)),
    );
    await Effect.runPromise(
      db.insert(tables.profile).values({
        userId: signIn.body.userId,
        sex: 'male',
        birthYear: 1992,
        heightCm: 180,
        weightKg: 85,
        activityLevel: 'moderate',
        goal: 'lose',
        rateKgPerWeek: 0.5,
      }),
    );
    await Effect.runPromise(
      db.insert(tables.weightEntry).values(
        Array.from({ length: 12 }, (_, index) => ({
          userId: signIn.body.userId,
          measuredAt: new Date(now - (26 - index * 2.3) * day),
          kg: 85 + (26 - index * 2.3) * -input.kgPerDay,
        })),
      ),
    );
    await Effect.runPromise(
      db.insert(tables.meal).values(
        Array.from({ length: 26 }, (_, index) => ({
          userId: signIn.body.userId,
          eatenAt: new Date(now - (26 - index) * day),
          mealType: 'lunch' as const,
          source: 'text' as const,
          status: 'analyzed' as const,
          title: 'La journée',
          totalKcal: input.eatenKcal,
          kcalLow: input.eatenKcal - 100,
          kcalHigh: input.eatenKcal + 100,
          proteinG: 120,
          carbG: 220,
          fatG: 70,
          fiberG: 25,
        })),
      ),
    );
    return { token: signIn.body.accessToken as string, today: dayKey(new Date(now), 'Europe/Paris') };
  }

  it('waits out the settling week and a full window before judging', async () => {
    const { token, today } = await history('young', { ageDays: 30, eatenKcal: 2000, kgPerDay: 0 });
    const response = await request(app.url)
      .get(`/days/${today}`)
      .set({ Authorization: `Bearer ${token}` })
      .expect(200);
    expect(response.body.adjustKcal).toBe(0);
    expect(response.body.adjustment).toBeNull();
  });

  it('reads a flat scale over a rich day as the day, not the body', async () => {
    // Eating 2800 against a 2263 objective and not losing: this body spends
    // about 2800, so the day that loses half a kilo is about where it stands.
    const { token, today } = await history('rich', { ageDays: 40, eatenKcal: 2800, kgPerDay: 0 });
    const response = await request(app.url)
      .get(`/days/${today}`)
      .set({ Authorization: `Bearer ${token}` })
      .expect(200);
    expect(response.body.adjustKcal).toBe(0);
  });

  it('believes the scale over the formula, once four weeks are on the books', async () => {
    // Eating the 2000 logged and barely losing: this body spends less than
    // the formula thinks, and the day gets smaller.
    const { token, today } = await history('slow', { ageDays: 40, eatenKcal: 2000, kgPerDay: 0.003 });

    const response = await request(app.url)
      .get(`/days/${today}`)
      .set({ Authorization: `Bearer ${token}` })
      .expect(200);

    expect(response.body.adjustKcal).toBeLessThan(0);
    expect(response.body.adjustKcal).toBeGreaterThanOrEqual(-200);
    expect(response.body.adjustment).not.toBeNull();
    expect(response.body.adjustment.askedKgPerWeek).toBe(-0.5);

    // The notice is shown once.
    await request(app.url)
      .post('/objective/seen')
      .set({ Authorization: `Bearer ${token}` })
      .expect(204);
    const seen = await request(app.url)
      .get(`/days/${today}`)
      .set({ Authorization: `Bearer ${token}` })
      .expect(200);
    expect(seen.body.adjustment).toBeNull();
    expect(seen.body.adjustKcal).toBe(response.body.adjustKcal);

    // And giving it back restores the formula's own figure.
    await request(app.url)
      .post('/objective/undo')
      .set({ Authorization: `Bearer ${token}` })
      .expect(204);
    const undone = await request(app.url)
      .get(`/days/${today}`)
      .set({ Authorization: `Bearer ${token}` })
      .expect(200);
    expect(undone.body.adjustKcal).toBe(0);
  });

  it('leaves the objective alone and says so when the days fall under the floor', async () => {
    // Eating 1400 against a 2104 floor and losing about a kilo a week: the
    // objective is right, the days are what is too thin.
    const { token, today } = await history('lean', { ageDays: 40, eatenKcal: 1400, kgPerDay: -0.15 });
    const response = await request(app.url)
      .get(`/days/${today}`)
      .set({ Authorization: `Bearer ${token}` })
      .expect(200);
    expect(response.body.adjustKcal).toBe(0);
    expect(response.body.adjustment.verdict).toBe('under_floor');
    expect(response.body.adjustment.deltaKcal).toBe(0);
  });

  it('takes one evening answer, and asks nothing more that day', async () => {
    const today = dayKey(new Date(), 'Europe/Paris');

    await request(app.url)
      .post('/days/hunger')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ level: 'hungry' })
      .expect(204);

    const response = await request(app.url)
      .get(`/days/${today}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(response.body.hunger).toBe('hungry');
    expect(response.body.asksHunger).toBe(false);
  });

  it('refuses an answer that is not one of the three', async () => {
    await request(app.url)
      .post('/days/hunger')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ level: 'affame' })
      .expect(400);
  });

  it('rejects a malformed date', async () => {
    await request(app.url).get('/days/not-a-date').set('Authorization', `Bearer ${accessToken}`).expect(400);
  });
});
