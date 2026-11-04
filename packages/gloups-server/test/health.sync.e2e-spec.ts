import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('health sync', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessToken: string;
  let userId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const signIn = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-health-1' });
    accessToken = signIn.body.accessToken;
    userId = signIn.body.userId;

    await prisma.profile.create({
      data: {
        userId,
        sex: 'MALE',
        birthYear: 1992,
        heightCm: 180,
        weightKg: 76,
        activityLevel: 'MODERATE',
        goal: 'LOSE',
        rateKgPerWeek: 0.5,
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { installationId: { startsWith: 'test-health-' } } });
    await app.close();
  });

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });
  let firstActive = 0;

  it('folds the burned calories into the day budget', async () => {
    await request(app.getHttpServer())
      .post('/health/sync')
      .set(auth())
      .send({
        activity: [{ date: '2026-09-02', activeKcal: 1200, steps: 11200 }],
        weights: [],
      })
      .expect(201);

    const day = await request(app.getHttpServer())
      .get('/days/2026-09-02')
      .set(auth())
      .expect(200);

    // Half of what the watch adds over a moderate day is paid back, not all 1200.
    expect(day.body.activeKcal).toBeGreaterThan(900);
    expect(day.body.activeKcal).toBeLessThan(1200);
    expect(day.body.objectiveSource).toBe('measured');
    firstActive = day.body.activeKcal;
  });

  it('replaces a day rather than piling readings up', async () => {
    await request(app.getHttpServer())
      .post('/health/sync')
      .set(auth())
      .send({
        activity: [{ date: '2026-09-02', activeKcal: 1300, steps: 13000 }],
        weights: [],
      })
      .expect(201);

    const day = await request(app.getHttpServer()).get('/days/2026-09-02').set(auth());
    // 100 more on the watch is 50 more to eat; piled up, it would be hundreds.
    expect(day.body.activeKcal).toBe(firstActive + 50);
  });

  it('never overwrites a weight the user typed in', async () => {
    const measuredAt = '2026-09-12T07:00:00.000Z';

    await request(app.getHttpServer())
      .post('/health/weight')
      .set(auth())
      .send({ kg: 74.2, measuredAt })
      .expect(201);

    const summary = await request(app.getHttpServer())
      .post('/health/sync')
      .set(auth())
      .send({ activity: [], weights: [{ measuredAt, kg: 99 }] })
      .expect(201);

    expect(summary.body.weightsSkipped).toBe(1);
    expect(summary.body.weightsWritten).toBe(0);

    const stored = await prisma.weightEntry.findFirstOrThrow({
      where: { userId, measuredAt: new Date(measuredAt) },
    });
    expect(stored.kg).toBe(74.2);
    expect(stored.source).toBe('MANUAL');
  });

  it('accepts a scale reading on an instant the user never touched', async () => {
    const summary = await request(app.getHttpServer())
      .post('/health/sync')
      .set(auth())
      .send({ activity: [], weights: [{ measuredAt: '2026-09-13T07:00:00.000Z', kg: 73.8 }] })
      .expect(201);

    expect(summary.body.weightsWritten).toBe(1);
  });

  it('keeps the profile weight in step with the latest reading', async () => {
    const profile = await prisma.profile.findUniqueOrThrow({ where: { userId } });
    expect(profile.weightKg).toBe(73.8);
  });

  it('returns the weight history newest first', async () => {
    const response = await request(app.getHttpServer())
      .get('/health/weight?days=365')
      .set(auth())
      .expect(200);

    expect(response.body.weights).toHaveLength(2);
    expect(response.body.weights[0].kg).toBe(73.8);
    expect(response.body.weights[1].kg).toBe(74.2);
  });

  it('takes a corrected scale reading and a long history in one sync', async () => {
    const history = Array.from({ length: 700 }, (_, index) => ({
      measuredAt: new Date(Date.UTC(2024, 9, 1) + index * 86_400_000).toISOString(),
      kg: 80 - index / 100,
    }));
    const summary = await request(app.getHttpServer())
      .post('/health/sync')
      .set(auth())
      .send({ activity: [], weights: [...history, { measuredAt: '2026-09-13T07:00:00.000Z', kg: 73.5 }] })
      .expect(201);

    expect(summary.body.weightsWritten).toBe(701);
    const corrected = await prisma.weightEntry.findFirstOrThrow({
      where: { userId, measuredAt: new Date('2026-09-13T07:00:00.000Z') },
    });
    expect(corrected.kg).toBe(73.5);
    expect(await prisma.weightEntry.count({ where: { userId } })).toBe(702);
  });

  it('rejects a weight outside anything plausible', async () => {
    await request(app.getHttpServer())
      .post('/health/weight')
      .set(auth())
      .send({ kg: 5 })
      .expect(400);
  });
});
