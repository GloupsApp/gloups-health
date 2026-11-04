import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { dayKey, type PlannedMeal, type WeekMeal } from '@mioum/contracts';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { AgentService } from '../src/ai/agent.service';
import { AgentStub } from './agent-stub';

const meal = (slot: number, title: string, totalKcal: number, ingredient: string): WeekMeal => ({
  slot, title, why: 'Croustillant dehors, fondant dedans.', minutes: 20, appliances: [], totalKcal,
  proteinG: 30, carbG: 40, fatG: 15, fiberG: 6,
  ingredients: [{ name: ingredient, quantity: '200 g', alternative: null }],
  steps: ['Fais dorer 6 min à feu vif.', 'Sers avec la sauce.'],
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

describe('week', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let claude: AgentStub;
  let accessToken: string;
  // Days ahead, so no moment is left behind by the clock while the test runs.
  const later = (days: number) => dayKey(new Date(Date.now() + days * 24 * 60 * 60 * 1000), 'Europe/Paris');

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
      .send({ installationId: 'test-week-1' });
    accessToken = signIn.body.accessToken;
    await request(app.getHttpServer())
      .put('/profile')
      .set({ Authorization: `Bearer ${accessToken}` })
      .send(onboarding)
      .expect(200);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { installationId: { startsWith: 'test-week-' } } });
    await app.close();
  });

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });

  it('plans every slot in one question, sized for its part of the day, with the shopping', async () => {
    const first = later(1);
    const second = later(2);
    const day = await request(app.getHttpServer()).get(`/days/${first}`).set(auth()).expect(200);
    const dinner = Math.round(day.body.budgetKcal * 0.27);
    claude.next = {
      meals: [
        meal(0, 'Poulet, riz, brocolis', Math.round(day.body.budgetKcal * 0.28), 'Filets de poulet'),
        meal(1, 'Saumon, quinoa', dinner, 'Pavés de saumon'),
        // Past its part: the day would end above its objective.
        meal(2, 'Raclette', Math.round(day.body.budgetKcal * 0.6), 'Fromage à raclette'),
      ],
    } as never;
    const calls = claude.calls;

    const response = await request(app.getHttpServer())
      .post('/week')
      .set(auth())
      .send({
        slots: [
          { date: first, mealType: 'lunch' },
          { date: first, mealType: 'dinner' },
          { date: second, mealType: 'dinner' },
        ],
      })
      .expect(200);

    expect(claude.calls).toBe(calls + 1);
    expect(claude.lastPrompt).toContain(`dîner: ${dinner} calories`);
    const planned = response.text
      .split('\n\n')
      .filter((event) => event.startsWith('event: meal'))
      .map((event) => (JSON.parse(event.split('data: ')[1]) as { meal: PlannedMeal }).meal);
    // The recipe travels with the plan: what makes it good, and how to cook it.
    expect(planned[0].description).toBe('Croustillant dehors, fondant dedans.');
    expect(planned[0].steps).toEqual(['Fais dorer 6 min à feu vif.', 'Sers avec la sauce.']);
    expect(planned.map((one) => [one.date, one.mealType, one.title])).toEqual([
      [first, 'lunch', 'Poulet, riz, brocolis'],
      [first, 'dinner', 'Saumon, quinoa'],
    ]);

    const list = await request(app.getHttpServer()).get('/shopping').set(auth()).expect(200);
    expect(list.body.items.map((item: { name: string }) => item.name).sort()).toEqual([
      'Filets de poulet',
      'Pavés de saumon',
    ]);
  });

  it('refuses a week whose days are already full, without spending a question', async () => {
    const date = later(3);
    await request(app.getHttpServer())
      .post('/planned')
      .set(auth())
      .send({ date, mealType: 'lunch', title: 'Buffet', totalKcal: 5000, minutes: null, ingredients: [] })
      .expect(201);
    const calls = claude.calls;

    await request(app.getHttpServer())
      .post('/week')
      .set(auth())
      .send({ slots: [{ date, mealType: 'dinner' }] })
      .expect(422);
    expect(claude.calls).toBe(calls);
  });

  it('starts the week over, taking the lines not yet bought with it', async () => {
    const from = later(1);
    const to = later(7);
    await request(app.getHttpServer()).delete(`/planned?from=${from}&to=${to}`).set(auth()).expect(204);

    const left = await request(app.getHttpServer()).get(`/planned?from=${from}&to=${to}`).set(auth()).expect(200);
    expect(left.body.planned).toEqual([]);
    const list = await request(app.getHttpServer()).get('/shopping').set(auth()).expect(200);
    expect(list.body.items).toEqual([]);
  });

  it('keeps a moment open for the others when it is planned in the same week', async () => {
    const date = later(4);
    // Said to be skipped, and yet asked for: the dinner must not take its part too.
    await request(app.getHttpServer())
      .post(`/days/${date}/fasted`)
      .set(auth())
      .send({ mealType: 'lunch', fasted: true })
      .expect((response) => expect(response.status).toBeLessThan(300));
    await request(app.getHttpServer())
      .post('/planned')
      .set(auth())
      .send({ date: later(5), mealType: 'dinner', title: 'Tajine de lotte', totalKcal: 500, minutes: null, ingredients: [] })
      .expect(201);
    const day = await request(app.getHttpServer()).get(`/days/${date}`).set(auth()).expect(200);
    claude.next = { meals: [] } as never;

    await request(app.getHttpServer())
      .post('/week')
      .set(auth())
      .send({ slots: [{ date, mealType: 'lunch' }, { date, mealType: 'dinner' }] })
      .expect(200);

    expect(claude.lastPrompt).toContain(`dîner: ${Math.round(day.body.budgetKcal * 0.27)} calories`);
    // What is already planned is not served again; the classics need no direction from elsewhere.
    expect(claude.lastPrompt).toMatch(/à ne pas reproposer: .*Tajine de lotte/);
    expect(claude.lastPrompt).toContain('Elle préfère les classiques');
    expect(claude.lastPrompt).not.toContain('Piste pour cette fois');

    await request(app.getHttpServer())
      .put('/kitchen')
      .set(auth())
      .send({ equipment: ['oven', 'hob'], household: 1, diet: 'omnivore', allergies: [], dislikes: '', novelty: true })
      .expect(200);
    await request(app.getHttpServer())
      .post('/week')
      .set(auth())
      .send({ slots: [{ date, mealType: 'dinner' }] })
      .expect(200);
    expect(claude.lastPrompt).toContain('Piste pour cette fois: ');
  });
});

