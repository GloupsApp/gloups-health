import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { dayKey, type MealIdea } from '@mioum/contracts';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { AgentService } from '../src/ai/agent.service';
import { AgentStub } from './agent-stub';

const idea = (title: string, totalKcal: number): MealIdea => ({
  title, why: 'De quoi tenir.', minutes: 10, appliances: [], totalKcal,
  proteinG: 30, carbG: 40, fatG: 15, fiberG: 5, ingredients: [{ name: 'Oeufs', quantity: '2', alternative: null }],
  steps: [],
});

const onboarding = {
  sex: 'male',
  birthYear: 1992,
  heightCm: 180,
  weightKg: 75,
  activityLevel: 'moderate',
  goal: 'lose',
  rateKgPerWeek: 0.5,
};

describe('ideas', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let claude: AgentStub;
  let accessToken: string;
  // Tomorrow, so no moment is left behind by the clock while the test runs.
  const day = dayKey(new Date(Date.now() + 24 * 60 * 60 * 1000), 'Europe/Paris');

  beforeAll(async () => {
    claude = new AgentStub();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AgentService)
      .useValue(claude)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const signIn = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-ideas-1' });
    accessToken = signIn.body.accessToken;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { installationId: { startsWith: 'test-ideas-' } } });
    await app.close();
  });

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });

  const ask = async (mealType: string) => {
    const response = await request(app.getHttpServer())
      .post('/ideas')
      .set(auth())
      .send({ date: day, mealType })
      .expect(200);
    return response.text
      .split('\n\n')
      .filter((event) => event.startsWith('event: idea'))
      .map((event) => (JSON.parse(event.split('data: ')[1]) as { idea: MealIdea }).idea.title);
  };

  const remaining = async () => {
    const summary = await request(app.getHttpServer()).get(`/days/${day}`).set(auth()).expect(200);
    return summary.body.remainingKcal - summary.body.plannedKcal;
  };

  const target = () => Number(/dont environ (\d+) pour ce repas/.exec(claude.lastPrompt)?.[1]);

  it('sizes a dinner for its part of the day, leaving room for a dessert', async () => {
    await request(app.getHttpServer()).put('/profile').set(auth()).send(onboarding).expect(200);
    const left = await remaining();
    const share = Math.round(left * 0.27);
    claude.next = { ideas: [idea('Poisson, riz', share), idea('Curry', share + 40), idea('Raclette', Math.round(left * 0.5))] } as never;

    const titles = await ask('dinner');

    expect(Math.abs(target() - share)).toBeLessThanOrEqual(1);
    expect(titles).toEqual(['Poisson, riz', 'Curry']);
  });

  it('keeps a snack or a dessert to its own part', async () => {
    const left = await remaining();
    claude.next = { ideas: [idea('Yaourt, miel', 150), idea('Crumble', 600)] } as never;

    expect(await ask('snack')).toEqual(['Yaourt, miel']);
    expect(Math.abs(target() - left * 0.1)).toBeLessThanOrEqual(1);
  });

  it('gives the meals usually skipped to the ones that are eaten', async () => {
    await request(app.getHttpServer())
      .put('/profile')
      .set(auth())
      .send({ ...onboarding, skippedMoments: ['breakfast'] })
      .expect(200);
    const left = await remaining();
    claude.next = { ideas: [idea('Poulet, riz', Math.round((left * 0.28) / 0.8))] } as never;

    expect(await ask('lunch')).toEqual(['Poulet, riz']);
    expect(Math.abs(target() - (left * 0.28) / 0.8)).toBeLessThanOrEqual(1);
  });

  it('leaves the last meal of the day what is left, minus the dessert', async () => {
    await request(app.getHttpServer())
      .post(`/days/${day}/fasted`)
      .set(auth())
      .send({ mealType: 'lunch', fasted: true })
      .expect((response) => expect(response.status).toBeLessThan(300));
    const left = await remaining();
    const share = (left * 0.27) / 0.52;
    claude.next = { ideas: [idea('Saumon, quinoa', Math.round(share) - 20)] } as never;

    expect(await ask('dinner')).toEqual(['Saumon, quinoa']);
    expect(Math.abs(target() - share)).toBeLessThanOrEqual(1);
  });
});
