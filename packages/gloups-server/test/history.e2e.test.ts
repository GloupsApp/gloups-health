import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';

describe('meal history', () => {
  let app: TestApi;
  let db: Database;
  let accessToken: string;
  let userId: string;

  beforeAll(async () => {
    app = await startTestApi();
    db = app.db;

    const signIn = await request(app.url).post('/auth/anonymous').send({ installationId: 'test-history-1' });
    accessToken = signIn.body.accessToken;
    userId = signIn.body.userId;

    // Twelve meals spread over twelve days, plus one that never got analysed.
    for (let day = 0; day < 12; day += 1) {
      await Effect.runPromise(
        db.insert(tables.meal).values({
          userId,
          eatenAt: new Date(Date.UTC(2026, 7, 20 - day, 12, 0, 0)),
          mealType: 'lunch',
          source: 'text',
          status: 'analyzed',
          title: `Repas ${day}`,
          totalKcal: 500 + day,
          kcalLow: 450,
          kcalHigh: 550,
          proteinG: 20,
          carbG: 50,
          fatG: 20,
        }),
      );
    }
    await Effect.runPromise(
      db.insert(tables.meal).values({
        userId,
        eatenAt: new Date(Date.UTC(2026, 7, 21, 12, 0, 0)),
        mealType: 'lunch',
        source: 'photo',
        status: 'pending',
        title: 'Photo en attente',
      }),
    );
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.installationId, 'test-history-%')));
    });
  });

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });

  it('returns the most recent meals first', async () => {
    const response = await request(app.url).get('/days?limit=10').set(auth()).expect(200);

    expect(response.body.meals).toHaveLength(10);
    expect(response.body.meals[0].title).toBe('Repas 0');
    expect(response.body.meals[9].title).toBe('Repas 9');
  });

  it('leaves out a meal that was never analysed', async () => {
    const response = await request(app.url).get('/days?limit=100').set(auth());
    const titles = response.body.meals.map((meal: { title: string }) => meal.title);

    expect(titles).not.toContain('Photo en attente');
    expect(titles).toHaveLength(12);
  });

  it('hands back a cursor while there is more, and stops when there is not', async () => {
    const first = await request(app.url).get('/days?limit=10').set(auth());
    expect(first.body.nextBefore).toEqual(expect.any(String));

    const second = await request(app.url)
      .get(`/days?limit=10&before=${encodeURIComponent(first.body.nextBefore)}`)
      .set(auth())
      .expect(200);

    expect(second.body.meals).toHaveLength(2);
    expect(second.body.nextBefore).toBeNull();
    expect(second.body.meals[0].title).toBe('Repas 10');
  });

  it('rejects a cursor that is not a date', async () => {
    await request(app.url).get('/days?before=hier').set(auth()).expect(400);
  });

  it('shows nothing of someone else journal', async () => {
    const other = await request(app.url).post('/auth/anonymous').send({ installationId: 'test-history-2' });

    const response = await request(app.url)
      .get('/days')
      .set({ Authorization: `Bearer ${other.body.accessToken}` })
      .expect(200);

    expect(response.body.meals).toEqual([]);
  });
});
