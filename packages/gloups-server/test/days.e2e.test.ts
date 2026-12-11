import { insertMeal, instant } from './fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { makeTestApi, testEffect, type TestApi } from './test-api';
import { Clock, DateTime, Effect } from 'effect';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';
import { dayKey } from '@gloups/contracts';
import { signIn } from './sign-in';

describe('days', () => {
  let app: TestApi;
  let db: Database['Service'];
  let accessToken: string;
  let userId: string;

  beforeAll(
    testEffect(function* () {
      app = yield* makeTestApi();
      db = app.db;

      const session = yield* signIn(app.url, 'test-days-1');
      accessToken = session.body.accessToken;
      userId = session.body.userId;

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
    }),
  );

  afterAll(
    testEffect(function* () {
      yield* app?.closeEffect(db.delete(tables.user).where(like(tables.user.email, 'test-days-%'))) ?? Effect.void;
    }),
  );

  it(
    'returns an empty day with the profile budget',
    testEffect(function* () {
      const response = yield* request(app.url)
        .get('/days/2026-09-09')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(response.body.budgetKcal).toBe(2101);
      expect(response.body.consumedKcal).toBe(0);
      expect(response.body.remainingKcal).toBe(2101);
      expect(response.body.meals).toEqual([]);
    }),
  );

  it(
    'keeps the profile day when the watch saw less than it plans',
    testEffect(function* () {
      yield* db
        .insert(tables.activityDay)
        .values({ userId, date: instant('2026-09-01T00:00:00.000Z'), activeKcal: 320, steps: 8400 });
      yield* insertMeal(
        db,
        {
          userId,
          eatenAt: instant('2026-09-01T08:10:00.000Z'),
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

      const response = yield* request(app.url)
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
    }),
  );

  it(
    'leaves a pending meal out of the total but counts it as pending',
    testEffect(function* () {
      yield* db.insert(tables.meal).values({
        userId,
        eatenAt: instant('2026-09-11T12:30:00.000Z'),
        mealType: 'lunch',
        source: 'photo',
        status: 'pending',
        title: 'Photo de 12h30',
      });

      const response = yield* request(app.url)
        .get('/days/2026-09-11')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(response.body.consumedKcal).toBe(0);
      expect(response.body.pendingCount).toBe(1);
      expect(response.body.meals).toHaveLength(1);
    }),
  );

  const day = 24 * 60 * 60 * 1000;
  /** The instant `ms` after the epoch, as the `Date` the database columns take. */
  const at = (ms: number) => DateTime.toDateUtc(DateTime.makeUnsafe(ms));

  /** An account of a given age, a profile asking for half a kilo a week, and four weeks on the books. */
  const history = Effect.fnUntraced(function* (
    label: string,
    input: { ageDays: number; eatenKcal: number; kgPerDay: number },
  ) {
    const session = yield* signIn(app.url, `test-days-adapt-${label}`);
    const now = yield* Clock.currentTimeMillis;
    yield* db
      .update(tables.user)
      .set({ createdAt: at(now - input.ageDays * day) })
      .where(eq(tables.user.id, session.body.userId));
    yield* db.insert(tables.profile).values({
      userId: session.body.userId,
      sex: 'male',
      birthYear: 1992,
      heightCm: 180,
      weightKg: 85,
      activityLevel: 'moderate',
      goal: 'lose',
      rateKgPerWeek: 0.5,
    });
    yield* db.insert(tables.weightEntry).values(
      Array.from({ length: 12 }, (_, index) => ({
        userId: session.body.userId,
        measuredAt: at(now - (26 - index * 2.3) * day),
        kg: 85 + (26 - index * 2.3) * -input.kgPerDay,
      })),
    );
    yield* db.insert(tables.meal).values(
      Array.from({ length: 26 }, (_, index) => ({
        userId: session.body.userId,
        eatenAt: at(now - (26 - index) * day),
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
    );
    return { token: session.body.accessToken as string, today: dayKey(at(now), 'Europe/Paris') };
  });

  it(
    'waits out the settling week and a full window before judging',
    testEffect(function* () {
      const { token, today } = yield* history('young', { ageDays: 30, eatenKcal: 2000, kgPerDay: 0 });
      const response = yield* request(app.url)
        .get(`/days/${today}`)
        .set({ Authorization: `Bearer ${token}` })
        .expect(200);
      expect(response.body.adjustKcal).toBe(0);
      expect(response.body.adjustment).toBeNull();
    }),
  );

  it(
    'reads a flat scale over a rich day as the day, not the body',
    testEffect(function* () {
      // Eating 2800 against a 2263 objective and not losing: this body spends
      // about 2800, so the day that loses half a kilo is about where it stands.
      const { token, today } = yield* history('rich', { ageDays: 40, eatenKcal: 2800, kgPerDay: 0 });
      const response = yield* request(app.url)
        .get(`/days/${today}`)
        .set({ Authorization: `Bearer ${token}` })
        .expect(200);
      expect(response.body.adjustKcal).toBe(0);
    }),
  );

  it(
    'believes the scale over the formula, once four weeks are on the books',
    testEffect(function* () {
      // Eating the 2000 logged and barely losing: this body spends less than
      // the formula thinks, and the day gets smaller.
      const { token, today } = yield* history('slow', { ageDays: 40, eatenKcal: 2000, kgPerDay: 0.003 });

      const response = yield* request(app.url)
        .get(`/days/${today}`)
        .set({ Authorization: `Bearer ${token}` })
        .expect(200);

      expect(response.body.adjustKcal).toBeLessThan(0);
      expect(response.body.adjustKcal).toBeGreaterThanOrEqual(-200);
      expect(response.body.adjustment).not.toBeNull();
      expect(response.body.adjustment.askedKgPerWeek).toBe(-0.5);

      // The notice is shown once.
      yield* request(app.url)
        .post('/objective/seen')
        .set({ Authorization: `Bearer ${token}` })
        .expect(204);
      const seen = yield* request(app.url)
        .get(`/days/${today}`)
        .set({ Authorization: `Bearer ${token}` })
        .expect(200);
      expect(seen.body.adjustment).toBeNull();
      expect(seen.body.adjustKcal).toBe(response.body.adjustKcal);

      // And giving it back restores the formula's own figure.
      yield* request(app.url)
        .post('/objective/undo')
        .set({ Authorization: `Bearer ${token}` })
        .expect(204);
      const undone = yield* request(app.url)
        .get(`/days/${today}`)
        .set({ Authorization: `Bearer ${token}` })
        .expect(200);
      expect(undone.body.adjustKcal).toBe(0);
    }),
  );

  it(
    'leaves the objective alone and says so when the days fall under the floor',
    testEffect(function* () {
      // Eating 1400 against a 2104 floor and losing about a kilo a week: the
      // objective is right, the days are what is too thin.
      const { token, today } = yield* history('lean', { ageDays: 40, eatenKcal: 1400, kgPerDay: -0.15 });
      const response = yield* request(app.url)
        .get(`/days/${today}`)
        .set({ Authorization: `Bearer ${token}` })
        .expect(200);
      expect(response.body.adjustKcal).toBe(0);
      expect(response.body.adjustment.verdict).toBe('under_floor');
      expect(response.body.adjustment.deltaKcal).toBe(0);
    }),
  );

  it(
    'takes one evening answer, and asks nothing more that day',
    testEffect(function* () {
      const today = yield* DateTime.now.pipe(Effect.map(DateTime.toDateUtc), Effect.map(dayKey('Europe/Paris')));

      yield* request(app.url)
        .post('/days/hunger')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ level: 'hungry' })
        .expect(204);

      const response = yield* request(app.url)
        .get(`/days/${today}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(response.body.hunger).toBe('hungry');
      expect(response.body.asksHunger).toBe(false);
    }),
  );

  it(
    'refuses an answer that is not one of the three',
    testEffect(function* () {
      yield* request(app.url)
        .post('/days/hunger')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ level: 'affame' })
        .expect(400);
    }),
  );

  it(
    'rejects a malformed date',
    testEffect(function* () {
      yield* request(app.url).get('/days/not-a-date').set('Authorization', `Bearer ${accessToken}`).expect(400);
    }),
  );
});
