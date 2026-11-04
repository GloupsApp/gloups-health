import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { weightHistorySchema } from '@mioum/contracts';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('weigh-ins', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let alice = { token: '', userId: '' };
  let mallory = { token: '', userId: '' };

  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const typed = hoursAgo(4);
  const synced = hoursAgo(28);
  const older = hoursAgo(52);

  const signIn = async (installationId: string) => {
    const response = await request(app.getHttpServer()).post('/auth/anonymous').send({ installationId });
    return { token: response.body.accessToken as string, userId: response.body.userId as string };
  };
  const as = (who: { token: string }) => ({ Authorization: `Bearer ${who.token}` });
  const list = async (who: { token: string }) =>
    weightHistorySchema.parse((await request(app.getHttpServer()).get('/health/weight?days=365').set(as(who)).expect(200)).body)
      .weights;
  const sync = (weights: { measuredAt: string; kg: number }[]) =>
    request(app.getHttpServer()).post('/health/sync').set(as(alice)).send({ activity: [], weights }).expect(201);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    alice = await signIn('test-weighins-alice');
    mallory = await signIn('test-weighins-mallory');
    await prisma.profile.create({
      data: {
        userId: alice.userId,
        sex: 'FEMALE',
        birthYear: 1990,
        heightCm: 168,
        weightKg: 70,
        activityLevel: 'LIGHT',
        goal: 'LOSE',
        rateKgPerWeek: 0.5,
      },
    });

    await sync([
      { measuredAt: synced, kg: 70.4 },
      { measuredAt: older, kg: 70.9 },
    ]);
    await request(app.getHttpServer())
      .post('/health/weight')
      .set(as(alice))
      .send({ kg: 70.1, measuredAt: typed })
      .expect(201);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { installationId: { startsWith: 'test-weighins-' } } });
    await app.close();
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

    const edited = await request(app.getHttpServer())
      .patch(`/health/weight/${latest.id}`)
      .set(as(alice))
      .send({ kg: 69.8 })
      .expect(200);
    expect(edited.body).toEqual({ id: latest.id, measuredAt: typed, kg: 69.8, source: 'MANUAL' });

    const profile = await prisma.profile.findUniqueOrThrow({ where: { userId: alice.userId } });
    expect(profile.weightKg).toBe(69.8);
    const progress = await request(app.getHttpServer()).get('/progress').set(as(alice)).expect(200);
    expect(progress.body.latestKg).toBe(69.8);
  });

  it('holds an edit to the bounds a weigh-in is created with', async () => {
    const [latest] = await list(alice);
    for (const kg of [19, 401, '70']) {
      await request(app.getHttpServer()).patch(`/health/weight/${latest.id}`).set(as(alice)).send({ kg }).expect(400);
    }
  });

  it('keeps a corrected Health reading as typed when the phone syncs it again', async () => {
    const reading = (await list(alice)).find((one) => one.measuredAt === synced)!;

    await request(app.getHttpServer())
      .patch(`/health/weight/${reading.id}`)
      .set(as(alice))
      .send({ kg: 70.2 })
      .expect(200);
    await sync([{ measuredAt: synced, kg: 70.4 }]);

    const after = (await list(alice)).find((one) => one.measuredAt === synced)!;
    expect(after).toMatchObject({ kg: 70.2, source: 'MANUAL' });
  });

  it('deletes a typed weigh-in, its Santé copy stays out, and progress reads the one before', async () => {
    const [latest] = await list(alice);

    await request(app.getHttpServer()).delete(`/health/weight/${latest.id}`).set(as(alice)).expect(204);
    await sync([{ measuredAt: typed, kg: 69.8 }]);

    expect((await list(alice)).map((one) => one.measuredAt)).toEqual([synced, older]);
    const progress = await request(app.getHttpServer()).get('/progress').set(as(alice)).expect(200);
    expect(progress.body.latestKg).toBe(70.2);
    const profile = await prisma.profile.findUniqueOrThrow({ where: { userId: alice.userId } });
    expect(profile.weightKg).toBe(70.2);
  });

  it('deletes a Health reading for good: the next sync does not bring it back', async () => {
    const reading = (await list(alice)).find((one) => one.measuredAt === older)!;
    expect(reading.source).toBe('HEALTH');

    await request(app.getHttpServer()).delete(`/health/weight/${reading.id}`).set(as(alice)).expect(204);
    const summary = await sync([{ measuredAt: older, kg: 70.9 }]);

    expect(summary.body.weightsSkipped).toBe(1);
    expect((await list(alice)).map((one) => one.measuredAt)).toEqual([synced]);
  });

  it('answers 404 on an unknown weigh-in', async () => {
    await request(app.getHttpServer()).delete('/health/weight/nope').set(as(alice)).expect(404);
    await request(app.getHttpServer()).patch('/health/weight/nope').set(as(alice)).send({ kg: 70 }).expect(404);
  });

  it('never lets one person see, edit or delete another one weigh-ins', async () => {
    const [theirs] = await list(alice);

    expect(await list(mallory)).toEqual([]);
    await request(app.getHttpServer())
      .patch(`/health/weight/${theirs.id}`)
      .set(as(mallory))
      .send({ kg: 99 })
      .expect(404);
    await request(app.getHttpServer()).delete(`/health/weight/${theirs.id}`).set(as(mallory)).expect(404);

    const [still] = await list(alice);
    expect(still).toEqual(theirs);
  });
});
