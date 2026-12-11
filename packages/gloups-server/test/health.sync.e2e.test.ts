import { instant, requireRow } from './fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { type TestApi, makeTestApi, testEffect } from './test-api';
import { Array as Arr, DateTime, Effect } from 'effect';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';
import { signIn } from './sign-in';

describe('health sync', () => {
  let app: TestApi;
  let db: Database['Service'];

  beforeAll(
    testEffect(function* () {
      app = yield* makeTestApi();
      db = app.db;
    }),
  );

  afterAll(
    testEffect(function* () {
      yield* app?.closeEffect(db.delete(tables.user).where(like(tables.user.email, 'test-health-%'))) ?? Effect.void;
    }),
  );

  /** A synthetic person of its own, with a profile, so each scenario starts from nothing. */
  const freshUser = Effect.fnUntraced(function* (label: string) {
    const session = yield* signIn(app.url, `test-health-${label}`);
    const { accessToken, userId } = session.body;
    yield* db.insert(tables.profile).values({
      userId,
      sex: 'male',
      birthYear: 1992,
      heightCm: 180,
      weightKg: 76,
      activityLevel: 'moderate',
      goal: 'lose',
      rateKgPerWeek: 0.5,
    });
    return { auth: () => ({ Authorization: `Bearer ${accessToken}` }), userId };
  });

  /** A weight typed in on the 12th, then a scale reading on the 13th. */
  const withTwoWeights = Effect.fnUntraced(function* (label: string) {
    const person = yield* freshUser(label);
    yield* request(app.url)
      .post('/health/weight')
      .set(person.auth())
      .send({ kg: 74.2, measuredAt: '2026-09-12T07:00:00.000Z' })
      .expect(201);
    yield* request(app.url)
      .post('/health/sync')
      .set(person.auth())
      .send({ activity: [], weights: [{ measuredAt: '2026-09-13T07:00:00.000Z', kg: 73.8 }] })
      .expect(201);
    return person;
  });

  const burned = (auth: () => Record<string, string>, activeKcal: number, steps: number) =>
    request(app.url)
      .post('/health/sync')
      .set(auth())
      .send({ activity: [{ date: '2026-09-02', activeKcal, steps }], weights: [] })
      .expect(201);

  it(
    'folds the burned calories into the day budget',
    testEffect(function* () {
      const { auth } = yield* freshUser('fold');
      yield* burned(auth, 1200, 11200);

      const day = yield* request(app.url).get('/days/2026-09-02').set(auth()).expect(200);

      // Half of what the watch adds over a moderate day is paid back, not all 1200.
      expect(day.body.activeKcal).toBeGreaterThan(900);
      expect(day.body.activeKcal).toBeLessThan(1200);
      expect(day.body.objectiveSource).toBe('measured');
    }),
  );

  it(
    'replaces a day rather than piling readings up',
    testEffect(function* () {
      const { auth } = yield* freshUser('replace');
      yield* burned(auth, 1200, 11200);
      const firstActive = (yield* request(app.url).get('/days/2026-09-02').set(auth()).expect(200)).body.activeKcal;
      yield* burned(auth, 1300, 13000);

      const day = yield* request(app.url).get('/days/2026-09-02').set(auth());
      // 100 more on the watch is 50 more to eat; piled up, it would be hundreds.
      expect(day.body.activeKcal).toBe(firstActive + 50);
    }),
  );

  it(
    'never overwrites a weight the user typed in',
    testEffect(function* () {
      const { auth, userId } = yield* freshUser('typed');
      const measuredAt = '2026-09-12T07:00:00.000Z';

      yield* request(app.url).post('/health/weight').set(auth()).send({ kg: 74.2, measuredAt }).expect(201);

      const summary = yield* request(app.url)
        .post('/health/sync')
        .set(auth())
        .send({ activity: [], weights: [{ measuredAt, kg: 99 }] })
        .expect(201);

      expect(summary.body.weightsSkipped).toBe(1);
      expect(summary.body.weightsWritten).toBe(0);

      const stored = yield* Effect.map(
        db.query.weightEntry.findFirst({ where: { userId, measuredAt: { eq: instant(measuredAt) } } }),
        requireRow,
      );
      expect(stored.kg).toBe(74.2);
      expect(stored.source).toBe('manual');
    }),
  );

  it(
    'accepts a scale reading on an instant the user never touched',
    testEffect(function* () {
      const { auth } = yield* freshUser('untouched');
      const summary = yield* request(app.url)
        .post('/health/sync')
        .set(auth())
        .send({ activity: [], weights: [{ measuredAt: '2026-09-13T07:00:00.000Z', kg: 73.8 }] })
        .expect(201);

      expect(summary.body.weightsWritten).toBe(1);
    }),
  );

  it(
    'keeps the profile weight in step with the latest reading',
    testEffect(function* () {
      const { userId } = yield* withTwoWeights('in-step');
      const profile = yield* Effect.map(db.query.profile.findFirst({ where: { userId } }), requireRow);
      expect(profile.weightKg).toBe(73.8);
    }),
  );

  it(
    'returns the weight history newest first',
    testEffect(function* () {
      const { auth } = yield* withTwoWeights('history');
      const response = yield* request(app.url).get('/health/weight?days=365').set(auth()).expect(200);

      expect(response.body.weights).toHaveLength(2);
      expect(response.body.weights[0].kg).toBe(73.8);
      expect(response.body.weights[1].kg).toBe(74.2);
    }),
  );

  it(
    'takes a corrected scale reading and a long history in one sync',
    testEffect(function* () {
      const { auth, userId } = yield* withTwoWeights('long-history');
      const history = Arr.makeBy(700, (index) => ({
        measuredAt: DateTime.formatIso(DateTime.makeUnsafe(Date.UTC(2024, 9, 1) + index * 86_400_000)),
        kg: 80 - index / 100,
      }));
      const summary = yield* request(app.url)
        .post('/health/sync')
        .set(auth())
        .send({ activity: [], weights: [...history, { measuredAt: '2026-09-13T07:00:00.000Z', kg: 73.5 }] })
        .expect(201);

      expect(summary.body.weightsWritten).toBe(701);
      const corrected = yield* Effect.map(
        db.query.weightEntry.findFirst({ where: { userId, measuredAt: { eq: instant('2026-09-13T07:00:00.000Z') } } }),
        requireRow,
      );
      expect(corrected.kg).toBe(73.5);
      expect(yield* db.$count(tables.weightEntry, eq(tables.weightEntry.userId, userId))).toBe(702);
    }),
  );

  it(
    'rejects a weight outside anything plausible',
    testEffect(function* () {
      const { auth } = yield* freshUser('implausible');
      yield* request(app.url).post('/health/weight').set(auth()).send({ kg: 5 }).expect(400);
    }),
  );
});
