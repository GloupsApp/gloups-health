import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { dayKey } from '@mioum/contracts';

describe('planned meals', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessToken: string;
  let userId: string;

  const today = dayKey(new Date(), 'Europe/Paris');

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const signIn = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-planned-1' });
    accessToken = signIn.body.accessToken;
    userId = signIn.body.userId;

    await prisma.profile.create({
      data: {
        userId,
        sex: 'MALE',
        birthYear: 1992,
        heightCm: 180,
        weightKg: 75,
        activityLevel: 'MODERATE',
        goal: 'LOSE',
        rateKgPerWeek: 0.5,
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { installationId: { startsWith: 'test-planned-' } } });
    await app.close();
  });

  const plan = (body: Record<string, unknown>) =>
    request(app.getHttpServer())
      .post('/planned')
      .set('authorization', `Bearer ${accessToken}`)
      .send({
        date: today,
        mealType: 'dinner',
        title: 'Cabillaud, riz, haricots',
        totalKcal: 512,
        proteinG: 38,
        carbG: 52,
        fatG: 11,
        fiberG: 9,
        minutes: 25,
        ingredients: [{ name: 'Cabillaud', quantity: '2 filets' }],
        ...body,
      });

  it('plans a meal, and the day carries it without counting it', async () => {
    const planned = await plan({});
    expect(planned.status).toBe(201);
    expect(planned.body.ingredients).toEqual([{ name: 'Cabillaud', quantity: '2 filets', alternative: null }]);

    const day = await request(app.getHttpServer())
      .get(`/days/${today}`)
      .set('authorization', `Bearer ${accessToken}`);
    expect(day.status).toBe(200);
    expect(day.body.planned).toHaveLength(1);
    expect(day.body.plannedKcal).toBe(512);
    expect(day.body.consumedKcal).toBe(0);
  });

  it('keeps one meal per slot', async () => {
    const second = await plan({ title: 'Omelette, salade', totalKcal: 430 });
    expect(second.status).toBe(201);

    const list = await request(app.getHttpServer())
      .get(`/planned?from=${today}&to=${today}`)
      .set('authorization', `Bearer ${accessToken}`);
    expect(list.body.planned).toHaveLength(1);
    expect(list.body.planned[0].title).toBe('Omelette, salade');
  });

  it('turns a plan into a meal once eaten, and stops planning it', async () => {
    const list = await request(app.getHttpServer())
      .get(`/planned?from=${today}&to=${today}`)
      .set('authorization', `Bearer ${accessToken}`);
    const id = list.body.planned[0].id;

    const eaten = await request(app.getHttpServer())
      .post(`/planned/${id}/eaten`)
      .set('authorization', `Bearer ${accessToken}`);
    expect(eaten.status).toBe(201);
    expect(eaten.body.totalKcal).toBe(430);

    const day = await request(app.getHttpServer())
      .get(`/days/${today}`)
      .set('authorization', `Bearer ${accessToken}`);
    expect(day.body.consumedKcal).toBe(430);
    expect(day.body.planned).toHaveLength(0);
    expect(day.body.plannedKcal).toBe(0);
  });
});
