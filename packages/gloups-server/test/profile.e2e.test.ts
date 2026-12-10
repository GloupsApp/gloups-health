import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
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

  it('records health consent, dated by the server', async () => {
    const auth = (await freshUser('consent')).auth();
    expect((await request(app.url).get('/me').set(auth)).body.healthConsent).toBeNull();

    const before = Date.now();
    const saved = await request(app.url).put('/me/health-consent').set(auth).send({ version: 1 });
    expect(saved.status).toBe(200);
    expect(saved.body.version).toBe(1);
    expect(new Date(saved.body.givenAt).getTime()).toBeGreaterThanOrEqual(before - 1000);

    expect((await request(app.url).get('/me').set(auth)).body.healthConsent).toEqual(saved.body);
  });

  it('refuses a health consent without a version', async () => {
    const { auth } = await freshUser('consent-version');
    const saved = await request(app.url)
      .put('/me/health-consent')
      .set(auth())
      .send({ version: 0 });
    expect(saved.status).toBe(400);
  });

  beforeAll(async () => {
    app = await startTestApi();
    db = app.db;
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-profile-%')));
    });
  });

  /** A synthetic person of its own, onboarded when asked, so no other scenario's tier or profile shows. */
  async function freshUser(label: string, { onboard = false } = {}) {
    const { accessToken, userId } = (await signInAs(app.url, `test-profile-${label}`)).body;
    const auth = () => ({ Authorization: `Bearer ${accessToken}` });
    if (onboard) await request(app.url).put('/profile').set(auth()).send(onboarding).expect(200);
    return { auth, userId };
  }

  const purchase = (userId: string) =>
    request(app.url)
      .post('/billing/webhook')
      .send({
        event: {
          type: 'INITIAL_PURCHASE',
          app_user_id: userId,
          product_id: 'gloups_monthly',
          expiration_at_ms: Date.now() + 30 * 86_400_000,
        },
      })
      .expect(200);

  it('derives the budget from the body rather than trusting the client', async () => {
    const { auth } = await freshUser('budget');
    const response = await request(app.url)
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, baseBudgetKcal: 9999 })
      .expect(200);

    expect(response.body.baseBudgetKcal).toBe(2101);
    expect(response.body.proteinTargetG).toBe(120);
  });

  it('keeps the meals usually gone without, and never all three', async () => {
    const { auth } = await freshUser('skipped');
    const saved = await request(app.url)
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, skippedMoments: ['breakfast'] })
      .expect(200);
    expect(saved.body.skippedMoments).toEqual(['breakfast']);

    await request(app.url)
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, skippedMoments: ['breakfast', 'lunch', 'dinner'] })
      .expect(400);

    await request(app.url).put('/profile').set(auth()).send(onboarding).expect(200);
  });

  it('applies that budget to the day straight away', async () => {
    const { auth } = await freshUser('day-budget', { onboard: true });
    const today = dayKey(new Date(), 'Europe/Paris');
    const day = await request(app.url).get(`/days/${today}`).set(auth()).expect(200);
    expect(day.body.baseBudgetKcal).toBe(2101);
  });

  it('starts the weight curve at the onboarding weight', async () => {
    const { auth } = await freshUser('weight-curve', { onboard: true });
    const weights = await request(app.url).get('/health/weight').set(auth()).expect(200);
    expect(weights.body.weights).toHaveLength(1);
    expect(weights.body.weights[0].kg).toBe(75);
  });

  it('reports the tier and both quotas', async () => {
    const { auth } = await freshUser('quotas', { onboard: true });
    const me = await request(app.url).get('/me').set(auth()).expect(200);

    expect(me.body.tier).toBe('free');
    expect(me.body.analyses.remaining).toBe(3);
    expect(me.body.coach.remaining).toBe(10);
    expect(me.body.profile.goal).toBe('lose');
  });

  it('refuses a minor, and a loss towards or from an underweight', async () => {
    const { auth } = await freshUser('minor');
    const year = new Date().getFullYear();
    await request(app.url)
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, birthYear: year - 15 })
      .expect(400);
    await request(app.url)
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, heightCm: 180, targetWeightKg: 55 })
      .expect(400);
    await request(app.url)
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, heightCm: 180, weightKg: 58, targetWeightKg: null })
      .expect(400);
  });

  it('reads a typed weight as a reading and an unchanged one as none', async () => {
    const signIn = await signInAs(app.url, 'test-profile-weight');
    const headers = { Authorization: `Bearer ${signIn.body.accessToken}` };
    const readings = () =>
      Effect.runPromise(db.query.weightEntry.findMany({ where: { userId: signIn.body.userId }, orderBy: { measuredAt: 'asc' } }));

    await request(app.url).put('/profile').set(headers).send(onboarding).expect(200);
    await request(app.url).put('/profile').set(headers).send({ ...onboarding, heightCm: 181 }).expect(200);
    expect((await readings()).map(({ kg }) => kg)).toEqual([75]);

    await request(app.url).put('/profile').set(headers).send({ ...onboarding, weightKg: 74 }).expect(200);
    expect((await readings()).map(({ kg }) => kg)).toEqual([75, 74]);
  });

  it('counts the fortnight review in the profile, as the day screen does', async () => {
    const signIn = await signInAs(app.url, 'test-profile-adjust');
    const headers = { Authorization: `Bearer ${signIn.body.accessToken}` };
    const before = await request(app.url).put('/profile').set(headers).send(onboarding).expect(200);
    expect(before.body.adjustKcal).toBe(0);

    await Effect.runPromise(
      db.update(tables.user).set({ budgetAdjustKcal: -100 }).where(eq(tables.user.id, signIn.body.userId)),
    );

    const saved = await request(app.url).put('/profile').set(headers).send(onboarding).expect(200);
    const read = await request(app.url).get('/me').set(headers).expect(200);
    expect(saved.body.adjustKcal).toBe(-100);
    expect(saved.body.baseBudgetKcal).toBe(before.body.baseBudgetKcal - 100);
    expect(read.body.profile).toMatchObject({
      adjustKcal: -100,
      baseBudgetKcal: saved.body.baseBudgetKcal,
    });
  });

  it('rejects an age that cannot be right', async () => {
    const { auth } = await freshUser('age');
    await request(app.url)
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, birthYear: 2025 })
      .expect(400);
  });

  it('turns a purchase into an unlimited tier', async () => {
    const { auth, userId } = await freshUser('purchase', { onboard: true });
    await purchase(userId);

    const me = await request(app.url).get('/me').set(auth());
    expect(me.body.tier).toBe('paid');
    expect(me.body.analyses.remaining).toBeNull();
  });

  it('takes it away again when the subscription expires', async () => {
    const { auth, userId } = await freshUser('expiry', { onboard: true });
    await purchase(userId);
    expect((await request(app.url).get('/me').set(auth())).body.tier).toBe('paid');
    await request(app.url)
      .post('/billing/webhook')
      .send({ event: { type: 'EXPIRATION', app_user_id: userId } })
      .expect(200);

    const me = await request(app.url).get('/me').set(auth());
    expect(me.body.tier).toBe('free');
  });

  it('keeps the latest event when an older one arrives late', async () => {
    const { auth, userId } = await freshUser('late-event', { onboard: true });
    const at = Date.now();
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

    await send('RENEWAL', at);
    const late = await send('EXPIRATION', at - 60_000);
    expect(late.body.handled).toBe(false);
    expect((await request(app.url).get('/me').set(auth())).body.tier).toBe('paid');

    await send('EXPIRATION', at + 1);
    expect((await request(app.url).get('/me').set(auth())).body.tier).toBe('free');
  });

  it('stops counting someone as paying at the end date, with or without an expiry event', async () => {
    const { auth, userId } = await freshUser('end-date', { onboard: true });
    await request(app.url)
      .post('/billing/webhook')
      .send({
        event: {
          type: 'RENEWAL',
          app_user_id: userId,
          product_id: 'gloups_monthly',
          expiration_at_ms: Date.now() - 1_000,
        },
      })
      .expect(200);

    const me = await request(app.url).get('/me').set(auth());
    expect(me.body.tier).toBe('free');
    expect(me.body.analyses.remaining).not.toBeNull();
  });

  it('shrugs off an event for someone it does not know', async () => {
    const response = await request(app.url)
      .post('/billing/webhook')
      .send({ event: { type: 'RENEWAL', app_user_id: 'nobody' } })
      .expect(200);

    expect(response.body.handled).toBe(false);
  });
});
