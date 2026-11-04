import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { dayKey } from '@mioum/contracts';

describe('profile and billing', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessToken: string;
  let userId: string;

  const onboarding = {
    sex: 'male',
    birthYear: 1992,
    heightCm: 180,
    weightKg: 75,
    activityLevel: 'moderate',
    goal: 'lose',
    rateKgPerWeek: 0.5,
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const signIn = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-profile-1' });
    accessToken = signIn.body.accessToken;
    userId = signIn.body.userId;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { installationId: { startsWith: 'test-profile-' } } });
    await app.close();
  });

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });

  it('derives the budget from the body rather than trusting the client', async () => {
    const response = await request(app.getHttpServer())
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, baseBudgetKcal: 9999 })
      .expect(200);

    expect(response.body.baseBudgetKcal).toBe(2101);
    expect(response.body.proteinTargetG).toBe(120);
  });

  it('keeps the meals usually gone without, and never all three', async () => {
    const saved = await request(app.getHttpServer())
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, skippedMoments: ['breakfast'] })
      .expect(200);
    expect(saved.body.skippedMoments).toEqual(['breakfast']);

    await request(app.getHttpServer())
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, skippedMoments: ['breakfast', 'lunch', 'dinner'] })
      .expect(400);

    await request(app.getHttpServer()).put('/profile').set(auth()).send(onboarding).expect(200);
  });

  it('applies that budget to the day straight away', async () => {
    const today = dayKey(new Date(), 'Europe/Paris');
    const day = await request(app.getHttpServer()).get(`/days/${today}`).set(auth()).expect(200);
    expect(day.body.baseBudgetKcal).toBe(2101);
  });

  it('starts the weight curve at the onboarding weight', async () => {
    const weights = await request(app.getHttpServer()).get('/health/weight').set(auth()).expect(200);
    expect(weights.body.weights).toHaveLength(1);
    expect(weights.body.weights[0].kg).toBe(75);
  });

  it('reports the tier and both quotas', async () => {
    const me = await request(app.getHttpServer()).get('/me').set(auth()).expect(200);

    expect(me.body.tier).toBe('free');
    expect(me.body.analyses.remaining).toBe(3);
    expect(me.body.coach.remaining).toBe(10);
    expect(me.body.profile.goal).toBe('lose');
  });

  it('refuses a minor, and a loss towards or from an underweight', async () => {
    const year = new Date().getFullYear();
    await request(app.getHttpServer()).put('/profile').set(auth()).send({ ...onboarding, birthYear: year - 15 }).expect(400);
    await request(app.getHttpServer())
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, heightCm: 180, targetWeightKg: 55 })
      .expect(400);
    await request(app.getHttpServer())
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, heightCm: 180, weightKg: 58, targetWeightKg: null })
      .expect(400);
  });

  it('rejects an age that cannot be right', async () => {
    await request(app.getHttpServer())
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, birthYear: 2025 })
      .expect(400);
  });

  it('turns a purchase into an unlimited tier', async () => {
    await request(app.getHttpServer())
      .post('/billing/webhook')
      .send({
        event: {
          type: 'INITIAL_PURCHASE',
          app_user_id: userId,
          product_id: 'mioum_monthly',
          expiration_at_ms: Date.now() + 30 * 86_400_000,
        },
      })
      .expect(200);

    const me = await request(app.getHttpServer()).get('/me').set(auth());
    expect(me.body.tier).toBe('paid');
    expect(me.body.analyses.remaining).toBeNull();
  });

  it('takes it away again when the subscription expires', async () => {
    await request(app.getHttpServer())
      .post('/billing/webhook')
      .send({ event: { type: 'EXPIRATION', app_user_id: userId } })
      .expect(200);

    const me = await request(app.getHttpServer()).get('/me').set(auth());
    expect(me.body.tier).toBe('free');
  });

  it('shrugs off an event for someone it does not know', async () => {
    const response = await request(app.getHttpServer())
      .post('/billing/webhook')
      .send({ event: { type: 'RENEWAL', app_user_id: 'nobody' } })
      .expect(200);

    expect(response.body.handled).toBe(false);
  });
});
