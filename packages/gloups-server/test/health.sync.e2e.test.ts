import { requireRow } from './fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';

describe('health sync', () => {
  let app: TestApi;
  let db: Database;
  let accessToken: string;
  let userId: string;

  beforeAll(async () => {
    app = await startTestApi();
    db = app.db;

    const signIn = await request(app.url).post('/auth/anonymous').send({ installationId: 'test-health-1' });
    accessToken = signIn.body.accessToken;
    userId = signIn.body.userId;

    await Effect.runPromise(
      db.insert(tables.profile).values({
        userId,
        sex: 'male',
        birthYear: 1992,
        heightCm: 180,
        weightKg: 76,
        activityLevel: 'moderate',
        goal: 'lose',
        rateKgPerWeek: 0.5,
      }),
    );
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.installationId, 'test-health-%')));
    });
  });

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });
  let firstActive = 0;

  it('folds the burned calories into the day budget', async () => {
    await request(app.url)
      .post('/health/sync')
      .set(auth())
      .send({
        activity: [{ date: '2026-09-02', activeKcal: 1200, steps: 11200 }],
        weights: [],
      })
      .expect(201);

    const day = await request(app.url).get('/days/2026-09-02').set(auth()).expect(200);

    // Half of what the watch adds over a moderate day is paid back, not all 1200.
    expect(day.body.activeKcal).toBeGreaterThan(900);
    expect(day.body.activeKcal).toBeLessThan(1200);
    expect(day.body.objectiveSource).toBe('measured');
    firstActive = day.body.activeKcal;
  });

  it('replaces a day rather than piling readings up', async () => {
    await request(app.url)
      .post('/health/sync')
      .set(auth())
      .send({
        activity: [{ date: '2026-09-02', activeKcal: 1300, steps: 13000 }],
        weights: [],
      })
      .expect(201);

    const day = await request(app.url).get('/days/2026-09-02').set(auth());
    // 100 more on the watch is 50 more to eat; piled up, it would be hundreds.
    expect(day.body.activeKcal).toBe(firstActive + 50);
  });

  it('never overwrites a weight the user typed in', async () => {
    const measuredAt = '2026-09-12T07:00:00.000Z';

    await request(app.url).post('/health/weight').set(auth()).send({ kg: 74.2, measuredAt }).expect(201);

    const summary = await request(app.url)
      .post('/health/sync')
      .set(auth())
      .send({ activity: [], weights: [{ measuredAt, kg: 99 }] })
      .expect(201);

    expect(summary.body.weightsSkipped).toBe(1);
    expect(summary.body.weightsWritten).toBe(0);

    const stored = await Effect.runPromise(
      Effect.map(
        db.query.weightEntry.findFirst({ where: { userId, measuredAt: { eq: new Date(measuredAt) } } }),
        requireRow,
      ),
    );
    expect(stored.kg).toBe(74.2);
    expect(stored.source).toBe('manual');
  });

  it('accepts a scale reading on an instant the user never touched', async () => {
    const summary = await request(app.url)
      .post('/health/sync')
      .set(auth())
      .send({ activity: [], weights: [{ measuredAt: '2026-09-13T07:00:00.000Z', kg: 73.8 }] })
      .expect(201);

    expect(summary.body.weightsWritten).toBe(1);
  });

  it('keeps the profile weight in step with the latest reading', async () => {
    const profile = await Effect.runPromise(Effect.map(db.query.profile.findFirst({ where: { userId } }), requireRow));
    expect(profile.weightKg).toBe(73.8);
  });

  it('returns the weight history newest first', async () => {
    const response = await request(app.url).get('/health/weight?days=365').set(auth()).expect(200);

    expect(response.body.weights).toHaveLength(2);
    expect(response.body.weights[0].kg).toBe(73.8);
    expect(response.body.weights[1].kg).toBe(74.2);
  });

  it('takes a corrected scale reading and a long history in one sync', async () => {
    const history = Array.from({ length: 700 }, (_, index) => ({
      measuredAt: new Date(Date.UTC(2024, 9, 1) + index * 86_400_000).toISOString(),
      kg: 80 - index / 100,
    }));
    const summary = await request(app.url)
      .post('/health/sync')
      .set(auth())
      .send({ activity: [], weights: [...history, { measuredAt: '2026-09-13T07:00:00.000Z', kg: 73.5 }] })
      .expect(201);

    expect(summary.body.weightsWritten).toBe(701);
    const corrected = await Effect.runPromise(
      Effect.map(
        db.query.weightEntry.findFirst({ where: { userId, measuredAt: { eq: new Date('2026-09-13T07:00:00.000Z') } } }),
        requireRow,
      ),
    );
    expect(corrected.kg).toBe(73.5);
    expect(await Effect.runPromise(db.$count(tables.weightEntry, eq(tables.weightEntry.userId, userId)))).toBe(702);
  });

  it('rejects a weight outside anything plausible', async () => {
    await request(app.url).post('/health/weight').set(auth()).send({ kg: 5 }).expect(400);
  });
});
