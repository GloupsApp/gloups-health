import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { dayKey, type BatchAnswer } from '@mioum/contracts';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { AgentService } from '../src/ai/agent.service';
import { AgentStub } from './agent-stub';

const answer: BatchAnswer = {
  recipes: [
    {
      title: 'Chili sin carne, riz',
      why: 'Se garde quatre jours et se congèle bien.',
      mealType: 'lunch',
      portions: 2,
      totalKcal: 560,
      proteinG: 28,
      carbG: 80,
      fatG: 12,
      fiberG: 16,
      appliances: ['hob'],
      freezes: true,
      reheat: '3 min au micro-ondes, couvercle entrouvert',
      finish: 'un peu de coriandre',
    },
    {
      title: 'Poulet rôti, patates douces',
      why: 'Le four travaille seul pendant que tu fais autre chose.',
      mealType: 'dinner',
      portions: 2,
      totalKcal: 590,
      proteinG: 42,
      carbG: 55,
      fatG: 18,
      fiberG: 8,
      appliances: ['oven'],
      freezes: true,
      reheat: '2 min au micro-ondes',
      finish: null,
    },
  ],
  steps: [
    { text: 'Enfourne poulet et patates douces, 200°C, 40 min', minutes: 40, appliance: 'oven', passive: true, recipe: 1 },
    { text: 'Fais revenir oignons et poivrons', minutes: 10, appliance: 'hob', passive: false, recipe: 0 },
    { text: 'Répartis dans les boîtes', minutes: 10, appliance: null, passive: false, recipe: null },
  ],
  shopping: [
    { name: 'Haricots rouges', quantity: '2 boîtes', alternative: null, recipes: [0] },
    { name: 'Filets de poulet', quantity: '300 g', alternative: 'escalopes de dinde', recipes: [1] },
    { name: 'Riz basmati', quantity: '400 g', alternative: null, recipes: [0] },
  ],
};

/** One dish written to take the chili's place, as a swap asks for. */
const swapAnswer: BatchAnswer = {
  recipes: [
    {
      title: 'Dahl de lentilles corail',
      why: 'Les lentilles corail cuisent vite et se réchauffent bien.',
      mealType: 'lunch',
      portions: 3,
      totalKcal: 540,
      proteinG: 26,
      carbG: 78,
      fatG: 12,
      fiberG: 14,
      appliances: ['hob'],
      freezes: true,
      reheat: '3 min au micro-ondes',
      finish: null,
    },
  ],
  steps: [{ text: 'Fais cuire les lentilles corail, 20 min', minutes: 20, appliance: 'hob', passive: true, recipe: 0 }],
  shopping: [{ name: 'Lentilles corail', quantity: '300 g', alternative: null, recipes: [0] }],
};

/** The days after today, as the phone would name them. */
function after(days: number): string {
  return dayKey(new Date(Date.now() + days * 86_400_000), 'Europe/Paris');
}

describe('batch cooking', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let claude: AgentStub;
  let accessToken: string;
  let userId: string;

  beforeAll(async () => {
    claude = new AgentStub();
    claude.next = answer as never;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AgentService)
      .useValue(claude)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const signIn = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-batch-1' });
    accessToken = signIn.body.accessToken;
    userId = signIn.body.userId;

    await prisma.profile.create({
      data: {
        userId,
        sex: 'FEMALE',
        birthYear: 1990,
        heightCm: 168,
        weightKg: 68,
        activityLevel: 'LIGHT',
        goal: 'LOSE',
        rateKgPerWeek: 0.4,
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { installationId: { startsWith: 'test-batch-' } } });
    await app.close();
  });

  const auth = () => ({ authorization: `Bearer ${accessToken}` });

  const kitchen = {
    equipment: ['oven', 'hob', 'airfryer', 'airfryer'],
    household: 2,
    diet: 'vegetarian',
    allergies: ['peanuts'],
    dislikes: ' coriandre ',
    pantry: ['Riz', 'riz'],
    cookingLevel: 'express',
  };

  it('keeps the kitchen, and hands it to the recipes', async () => {
    const saved = await request(app.getHttpServer()).put('/kitchen').set(auth()).send(kitchen);
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({
      equipment: ['oven', 'hob', 'airfryer'],
      household: 2,
      diet: 'vegetarian',
      allergies: ['peanuts'],
      dislikes: 'coriandre',
      pantry: ['riz'],
      cookingLevel: 'express',
      novelty: false,
    });

    const me = await request(app.getHttpServer()).get('/me').set(auth());
    expect(me.body.kitchen.equipment).toEqual(['oven', 'hob', 'airfryer']);
    expect(me.body.kitchen.household).toBe(2);

    const refused = await request(app.getHttpServer())
      .put('/kitchen')
      .set(auth())
      .send({ ...kitchen, equipment: ['barbecue'] });
    expect(refused.status).toBe(400);
  });

  it('composes a session, then plans every box and fills the list on yes', async () => {
    const composed = await request(app.getHttpServer())
      .post('/batch')
      .set(auth())
      .send({
        cookDate: after(0),
        people: 3,
        slots: [
          { date: after(1), mealType: 'lunch' },
          { date: after(1), mealType: 'dinner' },
          { date: after(2), mealType: 'lunch' },
          { date: after(2), mealType: 'dinner' },
        ],
      });
    expect(composed.status).toBe(200);
    expect(claude.lastPrompt).toContain('Déjeuners (lunch): 2 boîtes, dont 2 mangées dans les trois jours, en 1 plat.');
    expect(claude.lastPrompt).toContain('Temps disponible: 90 minutes.');
    // A box is the size of the same lunch cooked on the day: its part of an ordinary day.
    const today = await request(app.getHttpServer()).get(`/days/${dayKey(new Date(), 'Europe/Paris')}`).set(auth());
    expect(claude.lastPrompt).toContain(`Chaque boîte vise ${Math.round(today.body.baseBudgetKcal * 0.28)} calories`);
    expect(claude.lastPrompt).toContain('airfryer');
    expect(claude.lastPrompt).toContain('Personnes à table: 3');
    expect(claude.lastPrompt).toContain('arachides');
    expect(claude.lastPrompt).toContain('végétarien');
    expect(claude.lastPrompt).toContain("Elle n'aime pas: coriandre.");
    expect(claude.lastPrompt).toContain("Temps qu'elle veut passer en cuisine: express");

    const done = /event: done\ndata: (.+)/.exec(composed.text);
    expect(done).not.toBeNull();
    const batch = JSON.parse(done![1]).batch;
    expect(batch.boxes).toHaveLength(4);
    expect(batch.confirmed).toBe(false);

    // Nothing is planned before the person says yes.
    expect(await prisma.plannedMeal.count({ where: { userId } })).toBe(0);

    // A stream cut on the way still leaves its answer to pick up.
    const draft = await request(app.getHttpServer()).get('/batch/draft').set(auth());
    expect(draft.body.batch.id).toBe(batch.id);

    // One dish swapped, the others kept, over the same week.
    claude.next = swapAnswer as never;
    const swapped = await request(app.getHttpServer())
      .post(`/batch/${batch.id}/swap`)
      .set(auth())
      .send({ recipe: 0 });
    claude.next = answer as never;
    expect(swapped.status).toBe(200);
    expect(claude.lastPrompt).toContain('remplace le plat 0');
    expect(claude.lastPrompt).toContain('1. Poulet rôti, patates douces (dinner), 2 portions');
    const plan = JSON.parse(/event: done\ndata: (.+)/.exec(swapped.text)![1]).batch;
    // Only the swapped dish changes, and it keeps its moment and its boxes.
    expect(plan.recipes.map((recipe: { title: string }) => recipe.title)).toEqual([
      'Dahl de lentilles corail',
      'Poulet rôti, patates douces',
    ]);
    expect(plan.recipes[0].portions).toBe(2);
    expect(plan.steps.map((step: { text: string }) => step.text)).toEqual([
      'Enfourne poulet et patates douces, 200°C, 40 min',
      'Fais cuire les lentilles corail, 20 min',
      'Répartis dans les boîtes',
    ]);
    expect(plan.shopping.map((line: { name: string }) => line.name)).toEqual([
      'Filets de poulet',
      'Lentilles corail',
    ]);
    expect(await prisma.batchCook.count({ where: { userId } })).toBe(1);

    const confirmed = await request(app.getHttpServer())
      .post(`/batch/${batch.id}/confirm`)
      .set(auth());
    expect(confirmed.status).toBe(201);

    const planned = await prisma.plannedMeal.findMany({ where: { userId }, orderBy: [{ date: 'asc' }, { mealType: 'asc' }] });
    expect(planned).toHaveLength(4);
    expect(planned.every((meal) => meal.batchId === batch.id)).toBe(true);
    expect(planned[0].note).toContain('Au frigo.');

    const list = await request(app.getHttpServer()).get('/shopping').set(auth());
    const chicken = list.body.items.find((item: { name: string }) => item.name === 'Filets de poulet');
    expect(list.body.items).toHaveLength(2);
    expect(chicken).toMatchObject({
      batchId: batch.id,
      usedFor: 'Poulet rôti',
      alternative: 'escalopes de dinde',
    });

    const current = await request(app.getHttpServer()).get('/batch/current').set(auth());
    expect(current.body.batch.id).toBe(batch.id);

    const removed = await request(app.getHttpServer()).delete(`/batch/${batch.id}`).set(auth());
    expect(removed.status).toBe(204);
    expect(await prisma.plannedMeal.count({ where: { userId } })).toBe(0);
    expect(await prisma.shoppingItem.count({ where: { userId } })).toBe(2);
  });

  it('keeps only the latest proposal, and starts from scratch once it is thrown away', async () => {
    const week = {
      cookDate: after(0),
      people: 1,
      slots: [
        { date: after(1), mealType: 'lunch' },
        { date: after(2), mealType: 'lunch' },
      ],
    };
    await request(app.getHttpServer()).post('/batch').set(auth()).send(week).expect(200);
    const again = await request(app.getHttpServer()).post('/batch').set(auth()).send(week).expect(200);
    const latest = JSON.parse(/event: done\ndata: (.+)/.exec(again.text)![1]).batch;

    expect(await prisma.batchCook.count({ where: { userId, confirmed: false } })).toBe(1);
    const draft = await request(app.getHttpServer()).get('/batch/draft').set(auth());
    expect(draft.body.batch.id).toBe(latest.id);

    await request(app.getHttpServer()).delete(`/batch/${latest.id}`).set(auth()).expect(204);
    const none = await request(app.getHttpServer()).get('/batch/draft').set(auth());
    expect(none.body.batch).toBeNull();
  });

  it('prepares the boxes raw when they cook in the box, in a shorter session', async () => {
    const composed = await request(app.getHttpServer())
      .post('/batch')
      .set(auth())
      .send({
        cookDate: after(0),
        people: 1,
        inBox: true,
        slots: [
          { date: after(1), mealType: 'lunch' },
          { date: after(2), mealType: 'lunch' },
        ],
      })
      .expect(200);

    expect(claude.lastPrompt).toContain('Cuisson dans les boîtes: oui');
    expect(claude.lastPrompt).toContain('Temps disponible: 45 minutes.');
    const batch = JSON.parse(/event: done\ndata: (.+)/.exec(composed.text)![1]).batch;
    expect(batch.inBox).toBe(true);
  });
});
