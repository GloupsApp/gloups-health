import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Array as Arr, Clock, DateTime, Effect } from 'effect';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';
import { dayKey } from '@gloups/contracts';
import { signInAs } from './sign-in';

describe('profile and billing', () => {
  let app: TestApi;
  let db: Database['Service'];

  const onboarding = {
    sex: 'male',
    birthYear: 1992,
    heightCm: 180,
    weightKg: 75,
    activityLevel: 'moderate',
    goal: 'lose',
    rateKgPerWeek: 0.5,
  };

  it('records health consent, dated by the server', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { auth: authFor } = yield* freshUser('consent');
        const auth = authFor();
        const unasked = yield* Effect.promise(() => request(app.url).get('/me').set(auth));
        expect(unasked.body.healthConsent).toBeNull();

        const before = yield* Clock.currentTimeMillis;
        const saved = yield* Effect.promise(() =>
          request(app.url).put('/me/health-consent').set(auth).send({ version: 1 }),
        );
        expect(saved.status).toBe(200);
        expect(saved.body.version).toBe(1);
        expect(DateTime.toEpochMillis(DateTime.makeUnsafe(saved.body.givenAt))).toBeGreaterThanOrEqual(before - 1000);

        const given = yield* Effect.promise(() => request(app.url).get('/me').set(auth));
        expect(given.body.healthConsent).toEqual(saved.body);
      }),
    ));

  it('refuses a health consent without a version', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { auth } = yield* freshUser('consent-version');
        const saved = yield* Effect.promise(() =>
          request(app.url).put('/me/health-consent').set(auth()).send({ version: 0 }),
        );
        expect(saved.status).toBe(400);
      }),
    ));

  beforeAll(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        app = yield* Effect.promise(() => startTestApi());
        db = app.db;
      }),
    ),
  );

  afterAll(() =>
    app?.close(() =>
      Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-profile-%')).pipe(Effect.asVoid)),
    ),
  );

  /** A synthetic person of its own, onboarded when asked, so no other scenario's tier or profile shows. */
  const freshUser = Effect.fnUntraced(function* (label: string, { onboard = false }: { onboard?: boolean } = {}) {
    const signIn = yield* Effect.promise(() => signInAs(app.url, `test-profile-${label}`));
    const { accessToken, userId } = signIn.body;
    const auth = () => ({ Authorization: `Bearer ${accessToken}` });
    if (onboard) yield* Effect.promise(() => request(app.url).put('/profile').set(auth()).send(onboarding).expect(200));
    return { auth, userId };
  });

  const purchase = (userId: string) =>
    request(app.url)
      .post('/billing/webhook')
      .send({
        event: {
          type: 'INITIAL_PURCHASE',
          app_user_id: userId,
          product_id: 'gloups_monthly',
          expiration_at_ms: DateTime.toEpochMillis(DateTime.nowUnsafe()) + 30 * 86_400_000,
        },
      })
      .expect(200);

  it('derives the budget from the body rather than trusting the client', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { auth } = yield* freshUser('budget');
        const response = yield* Effect.promise(() =>
          request(app.url)
            .put('/profile')
            .set(auth())
            .send({ ...onboarding, baseBudgetKcal: 9999 })
            .expect(200),
        );

        expect(response.body.baseBudgetKcal).toBe(2101);
        expect(response.body.proteinTargetG).toBe(120);
      }),
    ));

  it('keeps the meals usually gone without, and never all three', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { auth } = yield* freshUser('skipped');
        const saved = yield* Effect.promise(() =>
          request(app.url)
            .put('/profile')
            .set(auth())
            .send({ ...onboarding, skippedMoments: ['breakfast'] })
            .expect(200),
        );
        expect(saved.body.skippedMoments).toEqual(['breakfast']);

        yield* Effect.promise(() =>
          request(app.url)
            .put('/profile')
            .set(auth())
            .send({ ...onboarding, skippedMoments: ['breakfast', 'lunch', 'dinner'] })
            .expect(400),
        );

        yield* Effect.promise(() => request(app.url).put('/profile').set(auth()).send(onboarding).expect(200));
      }),
    ));

  it('applies that budget to the day straight away', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { auth } = yield* freshUser('day-budget', { onboard: true });
        const now = yield* DateTime.now;
        const today = now.pipe(DateTime.toDateUtc, dayKey('Europe/Paris'));
        const day = yield* Effect.promise(() => request(app.url).get(`/days/${today}`).set(auth()).expect(200));
        expect(day.body.baseBudgetKcal).toBe(2101);
      }),
    ));

  it('starts the weight curve at the onboarding weight', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { auth } = yield* freshUser('weight-curve', { onboard: true });
        const weights = yield* Effect.promise(() => request(app.url).get('/health/weight').set(auth()).expect(200));
        expect(weights.body.weights).toHaveLength(1);
        expect(weights.body.weights[0].kg).toBe(75);
      }),
    ));

  it('reports the tier and both quotas', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { auth } = yield* freshUser('quotas', { onboard: true });
        const me = yield* Effect.promise(() => request(app.url).get('/me').set(auth()).expect(200));

        expect(me.body.tier).toBe('free');
        expect(me.body.analyses.remaining).toBe(3);
        expect(me.body.coach.remaining).toBe(10);
        expect(me.body.profile.goal).toBe('lose');
      }),
    ));

  it('refuses a minor, and a loss towards or from an underweight', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { auth } = yield* freshUser('minor');
        const now = yield* DateTime.now;
        const year = DateTime.toDateUtc(now).getFullYear();
        yield* Effect.promise(() =>
          request(app.url)
            .put('/profile')
            .set(auth())
            .send({ ...onboarding, birthYear: year - 15 })
            .expect(400),
        );
        yield* Effect.promise(() =>
          request(app.url)
            .put('/profile')
            .set(auth())
            .send({ ...onboarding, heightCm: 180, targetWeightKg: 55 })
            .expect(400),
        );
        yield* Effect.promise(() =>
          request(app.url)
            .put('/profile')
            .set(auth())
            .send({ ...onboarding, heightCm: 180, weightKg: 58, targetWeightKg: null })
            .expect(400),
        );
      }),
    ));

  it('reads a typed weight as a reading and an unchanged one as none', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const signIn = yield* Effect.promise(() => signInAs(app.url, 'test-profile-weight'));
        const headers = { Authorization: `Bearer ${signIn.body.accessToken}` };
        const readings = () =>
          db.query.weightEntry.findMany({ where: { userId: signIn.body.userId }, orderBy: { measuredAt: 'asc' } });

        yield* Effect.promise(() => request(app.url).put('/profile').set(headers).send(onboarding).expect(200));
        yield* Effect.promise(() =>
          request(app.url)
            .put('/profile')
            .set(headers)
            .send({ ...onboarding, heightCm: 181 })
            .expect(200),
        );
        const first = yield* readings();
        expect(Arr.map(first, ({ kg }) => kg)).toEqual([75]);

        yield* Effect.promise(() =>
          request(app.url)
            .put('/profile')
            .set(headers)
            .send({ ...onboarding, weightKg: 74 })
            .expect(200),
        );
        const second = yield* readings();
        expect(Arr.map(second, ({ kg }) => kg)).toEqual([75, 74]);
      }),
    ));

  it('counts the fortnight review in the profile, as the day screen does', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const signIn = yield* Effect.promise(() => signInAs(app.url, 'test-profile-adjust'));
        const headers = { Authorization: `Bearer ${signIn.body.accessToken}` };
        const before = yield* Effect.promise(() =>
          request(app.url).put('/profile').set(headers).send(onboarding).expect(200),
        );
        expect(before.body.adjustKcal).toBe(0);

        yield* db.update(tables.user).set({ budgetAdjustKcal: -100 }).where(eq(tables.user.id, signIn.body.userId));

        const saved = yield* Effect.promise(() =>
          request(app.url).put('/profile').set(headers).send(onboarding).expect(200),
        );
        const read = yield* Effect.promise(() => request(app.url).get('/me').set(headers).expect(200));
        expect(saved.body.adjustKcal).toBe(-100);
        expect(saved.body.baseBudgetKcal).toBe(before.body.baseBudgetKcal - 100);
        expect(read.body.profile).toMatchObject({
          adjustKcal: -100,
          baseBudgetKcal: saved.body.baseBudgetKcal,
        });
      }),
    ));

  it('rejects an age that cannot be right', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { auth } = yield* freshUser('age');
        yield* Effect.promise(() =>
          request(app.url)
            .put('/profile')
            .set(auth())
            .send({ ...onboarding, birthYear: 2025 })
            .expect(400),
        );
      }),
    ));

  it('turns a purchase into an unlimited tier', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { auth, userId } = yield* freshUser('purchase', { onboard: true });
        yield* Effect.promise(() => purchase(userId));

        const me = yield* Effect.promise(() => request(app.url).get('/me').set(auth()));
        expect(me.body.tier).toBe('paid');
        expect(me.body.analyses.remaining).toBeNull();
      }),
    ));

  it('takes it away again when the subscription expires', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { auth, userId } = yield* freshUser('expiry', { onboard: true });
        yield* Effect.promise(() => purchase(userId));
        expect((yield* Effect.promise(() => request(app.url).get('/me').set(auth()))).body.tier).toBe('paid');
        yield* Effect.promise(() =>
          request(app.url)
            .post('/billing/webhook')
            .send({ event: { type: 'EXPIRATION', app_user_id: userId } })
            .expect(200),
        );

        const me = yield* Effect.promise(() => request(app.url).get('/me').set(auth()));
        expect(me.body.tier).toBe('free');
      }),
    ));

  it('keeps the latest event when an older one arrives late', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { auth, userId } = yield* freshUser('late-event', { onboard: true });
        const at = yield* Clock.currentTimeMillis;
        const send = (type: string, eventAt: number) =>
          request(app.url)
            .post('/billing/webhook')
            .send({
              event: {
                type,
                app_user_id: userId,
                product_id: 'gloups_monthly',
                expiration_at_ms: at + 30 * 86_400_000,
                event_timestamp_ms: eventAt,
              },
            })
            .expect(200);

        yield* Effect.promise(() => send('RENEWAL', at));
        const late = yield* Effect.promise(() => send('EXPIRATION', at - 60_000));
        expect(late.body.handled).toBe(false);
        expect((yield* Effect.promise(() => request(app.url).get('/me').set(auth()))).body.tier).toBe('paid');

        yield* Effect.promise(() => send('EXPIRATION', at + 1));
        expect((yield* Effect.promise(() => request(app.url).get('/me').set(auth()))).body.tier).toBe('free');
      }),
    ));

  it('stops counting someone as paying at the end date, with or without an expiry event', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { auth, userId } = yield* freshUser('end-date', { onboard: true });
        const now = yield* Clock.currentTimeMillis;
        yield* Effect.promise(() =>
          request(app.url)
            .post('/billing/webhook')
            .send({
              event: {
                type: 'RENEWAL',
                app_user_id: userId,
                product_id: 'gloups_monthly',
                expiration_at_ms: now - 1_000,
              },
            })
            .expect(200),
        );

        const me = yield* Effect.promise(() => request(app.url).get('/me').set(auth()));
        expect(me.body.tier).toBe('free');
        expect(me.body.analyses.remaining).not.toBeNull();
      }),
    ));

  it('shrugs off an event for someone it does not know', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* Effect.promise(() =>
          request(app.url)
            .post('/billing/webhook')
            .send({ event: { type: 'RENEWAL', app_user_id: 'nobody' } })
            .expect(200),
        );

        expect(response.body.handled).toBe(false);
      }),
    ));
});
