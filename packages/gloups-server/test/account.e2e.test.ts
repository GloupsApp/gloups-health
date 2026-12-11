import { insertMeal, instant } from './fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { makeTestApi, testEffect, type TestApi } from './test-api';
import { Effect } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';
import { emailFor, signIn } from './sign-in';
import { toJson } from '../src/shared/domain/json';

describe('account export and sign-in on another phone', () => {
  let app: TestApi;
  let db: Database['Service'];

  const signInBody = (label: string) => Effect.map(signIn(app.url, label), (session) => session.body);
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  const addMeal = (userId: string, title: string) =>
    insertMeal(
      db,
      {
        userId,
        eatenAt: instant('2026-10-01T12:30:00.000Z'),
        mealType: 'lunch',
        source: 'text',
        status: 'analyzed',
        title,
        totalKcal: 520,
        proteinG: 30,
        carbG: 60,
        fatG: 15,
      },
      [
        {
          name: 'Riz',
          quantity: 150,
          unit: 'g',
          grams: 150,
          kcal: 200,
          proteinG: 4,
          carbG: 44,
          fatG: 0.5,
          position: 0,
        },
        {
          name: 'Poulet',
          quantity: 120,
          unit: 'g',
          grams: 120,
          kcal: 320,
          proteinG: 26,
          carbG: 16,
          fatG: 14.5,
          position: 1,
        },
      ],
    );

  beforeAll(
    testEffect(function* () {
      app = yield* makeTestApi();
      db = app.db;
    }),
  );

  afterAll(
    testEffect(function* () {
      yield* app?.closeEffect(db.delete(tables.user).where(like(tables.user.email, 'test-account-%'))) ?? Effect.void;
    }),
  );

  describe('export', () => {
    it(
      'hands over everything kept, as a dated attachment',
      testEffect(function* () {
        const alice = yield* signInBody('test-account-export-alice');
        const mallory = yield* signInBody('test-account-export-mallory');
        yield* db.insert(tables.profile).values({
          userId: alice.userId,
          sex: 'female',
          birthYear: 1990,
          heightCm: 165,
          weightKg: 64,
          activityLevel: 'light',
          goal: 'lose',
          rateKgPerWeek: 0.3,
          timeZone: 'Europe/Paris',
        });
        yield* addMeal(alice.userId, 'Riz au poulet');
        yield* addMeal(mallory.userId, 'Pas le sien');
        yield* db
          .insert(tables.weightEntry)
          .values({ userId: alice.userId, measuredAt: instant('2026-10-02T07:00:00.000Z'), kg: 64.2 });
        yield* db
          .insert(tables.activityDay)
          .values({ userId: alice.userId, date: instant('2026-10-02'), activeKcal: 410, steps: 9000 });
        yield* db.insert(tables.plannedMeal).values({
          userId: alice.userId,
          date: instant('2026-10-12'),
          mealType: 'dinner',
          title: 'Soupe',
          totalKcal: 350,
        });
        yield* db
          .insert(tables.favorite)
          .values({ userId: alice.userId, kind: 'food', title: 'Pomme', items: [], totalKcal: 80 });

        const response = yield* request(app.url).get('/me/export').set(as(alice.accessToken)).expect(200);

        expect(response.headers['content-type']).toContain('application/json');
        expect(response.headers['content-disposition']).toMatch(
          /^attachment; filename="gloups-export-\d{4}-\d{2}-\d{2}\.json"$/,
        );
        const body = response.body;
        expect(body.account).toMatchObject({ email: emailFor('test-account-export-alice'), signInWith: ['EMAIL'] });
        expect(body.profile).toMatchObject({ sex: 'FEMALE', heightCm: 165, goal: 'LOSE' });
        expect(body.kitchen.diet).toBe('omnivore');
        expect(body.meals).toHaveLength(1);
        expect(body.meals[0]).toMatchObject({
          title: 'Riz au poulet',
          mealType: 'LUNCH',
          eatenAt: '2026-10-01T12:30:00.000Z',
        });
        expect(body.meals[0].items.map((item: { name: string }) => item.name)).toEqual(['Riz', 'Poulet']);
        expect(body.meals[0].items[1]).toMatchObject({ quantity: 120, unit: 'g', kcal: 320, proteinG: 26 });
        expect(body.weighIns).toEqual([{ measuredAt: '2026-10-02T07:00:00.000Z', kg: 64.2, source: 'MANUAL' }]);
        expect(body.activityDays).toEqual([{ date: '2026-10-02', activeKcal: 410, steps: 9000, source: 'HEALTH' }]);
        expect(body.plannedMeals[0]).toMatchObject({ date: '2026-10-12', mealType: 'DINNER', title: 'Soupe' });
        expect(body.favorites[0]).toMatchObject({ kind: 'FOOD', title: 'Pomme' });
        const json = yield* toJson(body);
        expect(json).not.toContain('Pas le sien');
        expect(json).not.toContain(alice.userId);
      }),
    );

    it(
      'asks for a session',
      testEffect(function* () {
        yield* request(app.url).get('/me/export').expect(401);
      }),
    );
  });

  describe('another phone', () => {
    it(
      'finds the same journal by signing in, and keeps the first phone signed in',
      testEffect(function* () {
        const firstPhone = yield* signInBody('test-account-two-phones');
        yield* addMeal(firstPhone.userId, 'Mon repas');

        const secondPhone = yield* signInBody('test-account-two-phones');

        expect(secondPhone.userId).toBe(firstPhone.userId);
        expect(secondPhone.accessToken).not.toBe(firstPhone.accessToken);
        const meals = yield* request(app.url).get('/me/export').set(as(secondPhone.accessToken)).expect(200);
        expect(meals.body.meals[0].title).toBe('Mon repas');
        yield* request(app.url).get('/me').set(as(firstPhone.accessToken)).expect(200);
      }),
    );

    it(
      'signing out one phone leaves the other signed in',
      testEffect(function* () {
        const kept = yield* signInBody('test-account-sign-out');
        const left = yield* signInBody('test-account-sign-out');

        yield* request(app.url).post('/api/auth/sign-out').set(as(left.accessToken)).send({}).expect(200);

        yield* request(app.url).get('/me').set(as(left.accessToken)).expect(401);
        yield* request(app.url).get('/me').set(as(kept.accessToken)).expect(200);
      }),
    );
  });
});
