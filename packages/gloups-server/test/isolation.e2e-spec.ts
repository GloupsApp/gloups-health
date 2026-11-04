import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Estimation } from '@mioum/contracts';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { AgentService } from '../src/ai/agent.service';
import { AgentStub } from './agent-stub';

const estimation: Estimation = {
  title: 'Salade de chèvre chaud',
  mealType: 'lunch',
  items: [
    { name: 'Salade', quantity: 200, unit: 'g', grams: 200, ciqualCode: null, hidden: false, kcal: 320, proteinG: 12, carbG: 18, fatG: 22, fiberG: 1.2, alcoholG: 0, alternatives: [], confidence: 0.6 },
  ],
  uncertainty: 0.15,
  notFood: false,
  scale: '',
};


/**
 * One person must never reach another's data through any route, and the answer
 * must be "not found" rather than "forbidden": confirming a resource exists is
 * already a leak.
 */
describe('tenant isolation', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let alice = { token: '', userId: '', mealId: '' };
  let mallory = { token: '', userId: '' };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AgentService)
      .useValue(stubWith(estimation))
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const sign = async (installationId: string) => {
      const response = await request(app.getHttpServer())
        .post('/auth/anonymous')
        .send({ installationId });
      return { token: response.body.accessToken as string, userId: response.body.userId as string };
    };

    alice = { ...(await sign('test-iso-alice')), mealId: '' };
    mallory = await sign('test-iso-mallory');

    await request(app.getHttpServer())
      .put('/profile')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        sex: 'female',
        birthYear: 1990,
        heightCm: 168,
        weightKg: 62,
        activityLevel: 'moderate',
        goal: 'maintain',
        rateKgPerWeek: 0,
      });

    const meal = await request(app.getHttpServer())
      .post('/analysis/text')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ text: 'une salade de chevre chaud', eatenAt: '2026-09-14T12:30:00.000Z' });
    alice.mealId = meal.body.meal.id;

    await request(app.getHttpServer())
      .post('/health/weight')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ kg: 62, measuredAt: '2026-09-14T07:00:00.000Z' });

    await request(app.getHttpServer())
      .post('/coach/messages')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ text: 'ma question privee' })
      .catch(() => undefined);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { installationId: { startsWith: 'test-iso-' } } });
    await prisma.analysisCache.deleteMany({});
    await app.close();
  });

  const asMallory = () => ({ Authorization: `Bearer ${mallory.token}` });

  it('cannot read a meal that is not theirs', async () => {
    await request(app.getHttpServer()).get(`/meals/${alice.mealId}`).set(asMallory()).expect(404);
  });

  it('cannot rename a meal that is not theirs', async () => {
    await request(app.getHttpServer())
      .patch(`/meals/${alice.mealId}`)
      .set(asMallory())
      .send({ title: 'volé' })
      .expect(404);

    const meal = await prisma.meal.findUniqueOrThrow({ where: { id: alice.mealId } });
    expect(meal.title).toBe('Salade de chèvre chaud');
  });

  it('cannot correct a meal that is not theirs', async () => {
    await request(app.getHttpServer())
      .post(`/meals/${alice.mealId}/correct`)
      .set(asMallory())
      .send({ text: 'beaucoup plus gros' })
      .expect(404);
  });

  it('cannot delete a meal that is not theirs', async () => {
    await request(app.getHttpServer()).delete(`/meals/${alice.mealId}`).set(asMallory()).expect(404);
    expect(await prisma.meal.findUnique({ where: { id: alice.mealId } })).not.toBeNull();
  });

  it('sees an empty day rather than someone else meals', async () => {
    const response = await request(app.getHttpServer())
      .get('/days/2026-09-14')
      .set(asMallory())
      .expect(200);

    expect(response.body.meals).toEqual([]);
    expect(response.body.consumedKcal).toBe(0);
  });

  it('sees no weight history but their own', async () => {
    const response = await request(app.getHttpServer())
      .get('/health/weight?days=365')
      .set(asMallory())
      .expect(200);

    expect(response.body).toEqual({ weights: [] });
  });

  it('sees no coach history but their own', async () => {
    const response = await request(app.getHttpServer())
      .get('/coach/messages')
      .set(asMallory())
      .expect(200);

    expect(response.body.messages).toEqual([]);
  });

  it('sees their own profile and quotas, not someone else', async () => {
    const response = await request(app.getHttpServer()).get('/me').set(asMallory()).expect(200);
    expect(response.body.profile).toBeNull();
  });

  it('sees empty progress rather than someone else trend', async () => {
    const response = await request(app.getHttpServer())
      .get('/progress')
      .set(asMallory())
      .expect(200);

    expect(response.body.month.some((day: { logged: boolean }) => day.logged)).toBe(false);
    expect(response.body.weights).toEqual([]);
    expect(response.body.trend).toBeNull();
  });

  it('cannot make themselves a paying user through the webhook without the secret', async () => {
    // With no secret configured the webhook is open by design in development,
    // so this asserts the identity check rather than the signature one.
    const response = await request(app.getHttpServer())
      .post('/billing/webhook')
      .send({ event: { type: 'INITIAL_PURCHASE', app_user_id: 'someone-who-does-not-exist' } })
      .expect(200);

    expect(response.body.handled).toBe(false);
  });

  it('refuses an unsigned webhook when it runs in production', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';

    try {
      await request(app.getHttpServer())
        .post('/billing/webhook')
        .send({ event: { type: 'INITIAL_PURCHASE', app_user_id: mallory.userId } })
        .expect(401);

      const user = await prisma.user.findUniqueOrThrow({ where: { id: mallory.userId } });
      expect(user.tier).toBe('FREE');
    } finally {
      process.env.NODE_ENV = previous;
    }
  });

  it('refuses a forged token', async () => {
    await request(app.getHttpServer())
      .get('/me')
      .set({ Authorization: 'Bearer not.a.real.token' })
      .expect(401);
  });
});

function stubWith(estimation: Estimation): AgentStub {
  const stub = new AgentStub();
  stub.next = estimation;
  return stub;
}
