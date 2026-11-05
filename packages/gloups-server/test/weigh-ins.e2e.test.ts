import { requireRow } from './fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import { weightHistorySchema, parse } from '@gloups/contracts';
import type { Database } from '../src/db/database';

describe('weigh-ins', () => {
  let app: TestApi;
  let db: Database;
  let alice = { token: '', userId: '' };
  let mallory = { token: '', userId: '' };

  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const typed = hoursAgo(4);
  const synced = hoursAgo(28);
  const older = hoursAgo(52);

  const signIn = async (installationId: string) => {
    const response = await request(app.url).post('/auth/anonymous').send({ installationId });
    return { token: response.body.accessToken as string, userId: response.body.userId as string };
  };
  const as = (who: { token: string }) => ({ Authorization: `Bearer ${who.token}` });
  const list = async (who: { token: string }) =>
    parse(weightHistorySchema, (await request(app.url).get('/health/weight?days=365').set(as(who)).expect(200)).body)
      .weights;
  const sync = (weights: { measuredAt: string; kg: number }[]) =>
    request(app.url).post('/health/sync').set(as(alice)).send({ activity: [], weights }).expect(201);

  beforeAll(async () => {
    app = await startTestApi();
    db = app.db;

    alice = await signIn('test-weighins-alice');
    mallory = await signIn('test-weighins-mallory');
    await Effect.runPromise(
      db.insert(tables.profile).values({
        userId: alice.userId,
        sex: 'female',
        birthYear: 1990,
        heightCm: 168,
        weightKg: 70,
        activityLevel: 'light',
        goal: 'lose',
        rateKgPerWeek: 0.5,
      }),
    );

    await sync([
      { measuredAt: synced, kg: 70.4 },
      { measuredAt: older, kg: 70.9 },
    ]);
    await request(app.url).post('/health/weight').set(as(alice)).send({ kg: 70.1, measuredAt: typed }).expect(201);
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.installationId, 'test-weighins-%')));
    });
  });

  it('lists the weigh-ins newest first, with what to address them by', async () => {
    const weights = await list(alice);

    expect(weights.map((one) => [one.measuredAt, one.kg, one.source])).toEqual([
      [typed, 70.1, 'MANUAL'],
      [synced, 70.4, 'HEALTH'],
      [older, 70.9, 'HEALTH'],
    ]);
    expect(weights.every((one) => typeof one.id === 'string')).toBe(true);
  });

  it('puts a typed weigh-in right, and the profile and progress follow', async () => {
    const [latest] = await list(alice);

    const edited = await request(app.url)
      .patch(`/health/weight/${latest.id}`)
      .set(as(alice))
      .send({ kg: 69.8 })
      .expect(200);
    expect(edited.body).toEqual({ id: latest.id, measuredAt: typed, kg: 69.8, source: 'MANUAL' });

    const profile = await Effect.runPromise(
      Effect.map(db.query.profile.findFirst({ where: { userId: alice.userId } }), requireRow),
    );
    expect(profile.weightKg).toBe(69.8);
    const progress = await request(app.url).get('/progress').set(as(alice)).expect(200);
    expect(progress.body.latestKg).toBe(69.8);
  });

  it('holds an edit to the bounds a weigh-in is created with', async () => {
    const [latest] = await list(alice);
    for (const kg of [19, 401, '70']) {
      await request(app.url).patch(`/health/weight/${latest.id}`).set(as(alice)).send({ kg }).expect(400);
    }
  });

  it('keeps a corrected Health reading as typed when the phone syncs it again', async () => {
    const reading = (await list(alice)).find((one) => one.measuredAt === synced)!;

    await request(app.url).patch(`/health/weight/${reading.id}`).set(as(alice)).send({ kg: 70.2 }).expect(200);
    await sync([{ measuredAt: synced, kg: 70.4 }]);

    const after = (await list(alice)).find((one) => one.measuredAt === synced)!;
    expect(after).toMatchObject({ kg: 70.2, source: 'MANUAL' });
  });

  it('deletes a typed weigh-in, its Santé copy stays out, and progress reads the one before', async () => {
    const [latest] = await list(alice);

    await request(app.url).delete(`/health/weight/${latest.id}`).set(as(alice)).expect(204);
    await sync([{ measuredAt: typed, kg: 69.8 }]);

    expect((await list(alice)).map((one) => one.measuredAt)).toEqual([synced, older]);
    const progress = await request(app.url).get('/progress').set(as(alice)).expect(200);
    expect(progress.body.latestKg).toBe(70.2);
    const profile = await Effect.runPromise(
      Effect.map(db.query.profile.findFirst({ where: { userId: alice.userId } }), requireRow),
    );
    expect(profile.weightKg).toBe(70.2);
  });

  it('deletes a Health reading for good: the next sync does not bring it back', async () => {
    const reading = (await list(alice)).find((one) => one.measuredAt === older)!;
    expect(reading.source).toBe('HEALTH');

    await request(app.url).delete(`/health/weight/${reading.id}`).set(as(alice)).expect(204);
    const summary = await sync([{ measuredAt: older, kg: 70.9 }]);

    expect(summary.body.weightsSkipped).toBe(1);
    expect((await list(alice)).map((one) => one.measuredAt)).toEqual([synced]);
  });

  it('answers 404 on an unknown weigh-in', async () => {
    await request(app.url).delete('/health/weight/nope').set(as(alice)).expect(404);
    await request(app.url).patch('/health/weight/nope').set(as(alice)).send({ kg: 70 }).expect(404);
  });

  it('never lets one person see, edit or delete another one weigh-ins', async () => {
    const [theirs] = await list(alice);

    expect(await list(mallory)).toEqual([]);
    await request(app.url).patch(`/health/weight/${theirs.id}`).set(as(mallory)).send({ kg: 99 }).expect(404);
    await request(app.url).delete(`/health/weight/${theirs.id}`).set(as(mallory)).expect(404);

    const [still] = await list(alice);
    expect(still).toEqual(theirs);
  });
});
