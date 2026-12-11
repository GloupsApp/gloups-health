import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { type TestApi, makeTestApi, testEffect } from './test-api';
import { DateTime, Effect } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';
import { signIn } from './sign-in';

describe('meal history', () => {
  let app: TestApi;
  let db: Database['Service'];
  let accessToken: string;
  let userId: string;

  beforeAll(
    testEffect(function* () {
      app = yield* makeTestApi();
      db = app.db;

      const session = yield* signIn(app.url, 'test-history-1');
      accessToken = session.body.accessToken;
      userId = session.body.userId;

      // Twelve meals spread over twelve days, plus one that never got analysed.
      for (let day = 0; day < 12; day += 1) {
        yield* db.insert(tables.meal).values({
          userId,
          eatenAt: DateTime.toDateUtc(DateTime.makeUnsafe(Date.UTC(2026, 7, 20 - day, 12, 0, 0))),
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
        });
      }
      yield* db.insert(tables.meal).values({
        userId,
        eatenAt: DateTime.toDateUtc(DateTime.makeUnsafe(Date.UTC(2026, 7, 21, 12, 0, 0))),
        mealType: 'lunch',
        source: 'photo',
        status: 'pending',
        title: 'Photo en attente',
      });
    }),
  );

  afterAll(
    testEffect(function* () {
      yield* app?.closeEffect(db.delete(tables.user).where(like(tables.user.email, 'test-history-%'))) ?? Effect.void;
    }),
  );

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });

  it(
    'returns the most recent meals first',
    testEffect(function* () {
      const response = yield* request(app.url).get('/days?limit=10').set(auth()).expect(200);

      expect(response.body.meals).toHaveLength(10);
      expect(response.body.meals[0].title).toBe('Repas 0');
      expect(response.body.meals[9].title).toBe('Repas 9');
    }),
  );

  it(
    'leaves out a meal that was never analysed',
    testEffect(function* () {
      const response = yield* request(app.url).get('/days?limit=100').set(auth());
      const titles = response.body.meals.map((meal: { title: string }) => meal.title);

      expect(titles).not.toContain('Photo en attente');
      expect(titles).toHaveLength(12);
    }),
  );

  it(
    'hands back a cursor while there is more, and stops when there is not',
    testEffect(function* () {
      const first = yield* request(app.url).get('/days?limit=10').set(auth());
      expect(first.body.nextBefore).toEqual(expect.any(String));

      const second = yield* request(app.url)
        .get(`/days?limit=10&before=${encodeURIComponent(first.body.nextBefore)}`)
        .set(auth())
        .expect(200);

      expect(second.body.meals).toHaveLength(2);
      expect(second.body.nextBefore).toBeNull();
      expect(second.body.meals[0].title).toBe('Repas 10');
    }),
  );

  it(
    'rejects a cursor that is not a date',
    testEffect(function* () {
      yield* request(app.url).get('/days?before=hier').set(auth()).expect(400);
    }),
  );

  it(
    'shows nothing of someone else journal',
    testEffect(function* () {
      const other = yield* signIn(app.url, 'test-history-2');

      const response = yield* request(app.url)
        .get('/days')
        .set({ Authorization: `Bearer ${other.body.accessToken}` })
        .expect(200);

      expect(response.body.meals).toEqual([]);
    }),
  );
});
