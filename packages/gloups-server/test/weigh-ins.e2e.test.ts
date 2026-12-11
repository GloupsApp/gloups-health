import { requireRow } from './fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Array as Arr, DateTime, Effect, Option } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import { weightHistorySchema, parse } from '@gloups/contracts';
import type { Database } from '../src/db/database';
import { signInAs } from './sign-in';

describe('weigh-ins', () => {
  let app: TestApi;
  let db: Database['Service'];

  const hoursAgo = (hours: number) => DateTime.nowUnsafe().pipe(DateTime.subtract({ hours }), DateTime.formatIso);
  const typed = hoursAgo(4);
  const synced = hoursAgo(28);
  const older = hoursAgo(52);

  const signIn = Effect.fnUntraced(function* (label: string) {
    const response = yield* Effect.promise(() => signInAs(app.url, label));
    return { token: response.body.accessToken as string, userId: response.body.userId as string };
  });
  const as = (who: { token: string }) => ({ Authorization: `Bearer ${who.token}` });
  const list = Effect.fnUntraced(function* (who: { token: string }) {
    const response = yield* Effect.promise(() =>
      request(app.url).get('/health/weight?days=365').set(as(who)).expect(200),
    );
    return parse(weightHistorySchema, response.body).weights;
  });
  const sync = (who: { token: string }, weights: { measuredAt: string; kg: number }[]) =>
    request(app.url).post('/health/sync').set(as(who)).send({ activity: [], weights }).expect(201);

  beforeAll(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        app = yield* Effect.promise(() => startTestApi());
        db = app.db;
      }),
    ),
  );

  /** Alice of one scenario: a profile, two readings from Health, then one typed in. */
  const aliceFor = Effect.fnUntraced(function* (label: string) {
    const alice = yield* signIn(`test-weighins-alice-${label}`);
    yield* db.insert(tables.profile).values({
      userId: alice.userId,
      sex: 'female',
      birthYear: 1990,
      heightCm: 168,
      weightKg: 70,
      activityLevel: 'light',
      goal: 'lose',
      rateKgPerWeek: 0.5,
    });

    yield* Effect.promise(() =>
      sync(alice, [
        { measuredAt: synced, kg: 70.4 },
        { measuredAt: older, kg: 70.9 },
      ]),
    );
    yield* Effect.promise(() =>
      request(app.url).post('/health/weight').set(as(alice)).send({ kg: 70.1, measuredAt: typed }).expect(201),
    );
    return alice;
  });

  const synchronised = Effect.fnUntraced(function* (alice: { token: string }) {
    const weights = yield* list(alice);
    return Arr.findFirst(weights, (one) => one.measuredAt === synced).pipe(Option.getOrThrow);
  });

  afterAll(() =>
    app?.close(() =>
      Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-weighins-%')).pipe(Effect.asVoid)),
    ),
  );

  it('lists the weigh-ins newest first, with what to address them by', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const alice = yield* aliceFor('list');
        const weights = yield* list(alice);

        expect(Arr.map(weights, (one) => [one.measuredAt, one.kg, one.source])).toEqual([
          [typed, 70.1, 'MANUAL'],
          [synced, 70.4, 'HEALTH'],
          [older, 70.9, 'HEALTH'],
        ]);
        expect(Arr.every(weights, (one) => typeof one.id === 'string')).toBe(true);
      }),
    ));

  it('puts a typed weigh-in right, and the profile and progress follow', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const alice = yield* aliceFor('edit');
        const [latest] = yield* list(alice);

        const edited = yield* Effect.promise(() =>
          request(app.url).patch(`/health/weight/${latest.id}`).set(as(alice)).send({ kg: 69.8 }).expect(200),
        );
        expect(edited.body).toEqual({ id: latest.id, measuredAt: typed, kg: 69.8, source: 'MANUAL' });

        const profile = yield* db.query.profile
          .findFirst({ where: { userId: alice.userId } })
          .pipe(Effect.map(requireRow));
        expect(profile.weightKg).toBe(69.8);
        const progress = yield* Effect.promise(() => request(app.url).get('/progress').set(as(alice)).expect(200));
        expect(progress.body.latestKg).toBe(69.8);
      }),
    ));

  it('holds an edit to the bounds a weigh-in is created with', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const alice = yield* aliceFor('bounds');
        const [latest] = yield* list(alice);
        for (const kg of [19, 401, '70']) {
          yield* Effect.promise(() =>
            request(app.url).patch(`/health/weight/${latest.id}`).set(as(alice)).send({ kg }).expect(400),
          );
        }
      }),
    ));

  it('keeps a corrected Health reading as typed when the phone syncs it again', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const alice = yield* aliceFor('corrected');
        const reading = yield* synchronised(alice);

        yield* Effect.promise(() =>
          request(app.url).patch(`/health/weight/${reading.id}`).set(as(alice)).send({ kg: 70.2 }).expect(200),
        );
        yield* Effect.promise(() => sync(alice, [{ measuredAt: synced, kg: 70.4 }]));

        const listed = yield* list(alice);
        const after = Arr.findFirst(listed, (one) => one.measuredAt === synced).pipe(Option.getOrThrow);
        expect(after).toMatchObject({ kg: 70.2, source: 'MANUAL' });
      }),
    ));

  it('deletes a typed weigh-in, its Santé copy stays out, and progress reads the one before', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const alice = yield* aliceFor('delete-typed');
        // The Health reading before it was put right to 70.2 by hand.
        const reading = yield* synchronised(alice);
        yield* Effect.promise(() =>
          request(app.url).patch(`/health/weight/${reading.id}`).set(as(alice)).send({ kg: 70.2 }).expect(200),
        );
        const [latest] = yield* list(alice);

        yield* Effect.promise(() => request(app.url).delete(`/health/weight/${latest.id}`).set(as(alice)).expect(204));
        yield* Effect.promise(() => sync(alice, [{ measuredAt: typed, kg: 69.8 }]));

        const left = yield* list(alice);
        expect(Arr.map(left, (one) => one.measuredAt)).toEqual([synced, older]);
        const progress = yield* Effect.promise(() => request(app.url).get('/progress').set(as(alice)).expect(200));
        expect(progress.body.latestKg).toBe(70.2);
        const profile = yield* db.query.profile
          .findFirst({ where: { userId: alice.userId } })
          .pipe(Effect.map(requireRow));
        expect(profile.weightKg).toBe(70.2);
      }),
    ));

  it('deletes a Health reading for good: the next sync does not bring it back', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const alice = yield* aliceFor('delete-health');
        // The typed weigh-in is gone already, so only the two Health readings are left.
        const [latest] = yield* list(alice);
        yield* Effect.promise(() => request(app.url).delete(`/health/weight/${latest.id}`).set(as(alice)).expect(204));
        const remaining = yield* list(alice);
        const reading = Arr.findFirst(remaining, (one) => one.measuredAt === older).pipe(Option.getOrThrow);
        expect(reading.source).toBe('HEALTH');

        yield* Effect.promise(() => request(app.url).delete(`/health/weight/${reading.id}`).set(as(alice)).expect(204));
        const summary = yield* Effect.promise(() => sync(alice, [{ measuredAt: older, kg: 70.9 }]));

        expect(summary.body.weightsSkipped).toBe(1);
        const left = yield* list(alice);
        expect(Arr.map(left, (one) => one.measuredAt)).toEqual([synced]);
      }),
    ));

  it('answers 404 on an unknown weigh-in', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const alice = yield* aliceFor('unknown');
        yield* Effect.promise(() => request(app.url).delete('/health/weight/nope').set(as(alice)).expect(404));
        yield* Effect.promise(() =>
          request(app.url).patch('/health/weight/nope').set(as(alice)).send({ kg: 70 }).expect(404),
        );
      }),
    ));

  it('never lets one person see, edit or delete another one weigh-ins', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const alice = yield* aliceFor('isolation');
        const mallory = yield* signIn('test-weighins-mallory');
        const [theirs] = yield* list(alice);

        const visible = yield* list(mallory);
        expect(visible).toEqual([]);
        yield* Effect.promise(() =>
          request(app.url).patch(`/health/weight/${theirs.id}`).set(as(mallory)).send({ kg: 99 }).expect(404),
        );
        yield* Effect.promise(() =>
          request(app.url).delete(`/health/weight/${theirs.id}`).set(as(mallory)).expect(404),
        );

        const [still] = yield* list(alice);
        expect(still).toEqual(theirs);
      }),
    ));
});
