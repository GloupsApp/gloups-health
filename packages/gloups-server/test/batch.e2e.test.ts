import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { and, eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import { dayKey, type BatchAnswer } from '@gloups/contracts';
import type { Database } from '../src/db/database';
import { AgentStub } from './agent-stub';
import { signInAs } from './sign-in';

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
    {
      text: 'Enfourne poulet et patates douces, 200°C, 40 min',
      minutes: 40,
      appliance: 'oven',
      passive: true,
      recipe: 1,
    },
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
  let app: TestApi;
  let db: Database['Service'];
  let claude: AgentStub;

  beforeAll(async () => {
    claude = new AgentStub();
    claude.next = answer as never;
    app = await startTestApi(claude);
    db = app.db;
  });

  /** A synthetic person of its own, with a profile, and the kitchen below saved when asked. */
  async function freshUser(label: string, { withKitchen = false } = {}) {
    const { accessToken, userId } = (await signInAs(app.url, `test-batch-${label}`)).body;
    const auth = () => ({ authorization: `Bearer ${accessToken}` });
    claude.next = answer as never;
    await Effect.runPromise(
      db.insert(tables.profile).values({
        userId,
        sex: 'female',
        birthYear: 1990,
        heightCm: 168,
        weightKg: 68,
        activityLevel: 'light',
        goal: 'lose',
        rateKgPerWeek: 0.4,
      }),
    );
    if (withKitchen) await request(app.url).put('/kitchen').set(auth()).send(kitchen).expect(200);
    return { auth, userId };
  }

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-batch-%')));
    });
  });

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
    const { auth } = await freshUser('kitchen');
    const saved = await request(app.url).put('/kitchen').set(auth()).send(kitchen);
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

    const me = await request(app.url).get('/me').set(auth());
    expect(me.body.kitchen.equipment).toEqual(['oven', 'hob', 'airfryer']);
    expect(me.body.kitchen.household).toBe(2);

    const refused = await request(app.url)
      .put('/kitchen')
      .set(auth())
      .send({ ...kitchen, equipment: ['barbecue'] });
    expect(refused.status).toBe(400);
  });

  it('composes a session, then plans every box and fills the list on yes', async () => {
    const { auth, userId } = await freshUser('compose', { withKitchen: true });
    const composed = await request(app.url)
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
    const today = await request(app.url)
      .get(`/days/${dayKey(new Date(), 'Europe/Paris')}`)
      .set(auth());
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
    expect(await Effect.runPromise(db.$count(tables.plannedMeal, eq(tables.plannedMeal.userId, userId)))).toBe(0);

    // A stream cut on the way still leaves its answer to pick up.
    const draft = await request(app.url).get('/batch/draft').set(auth());
    expect(draft.body.batch.id).toBe(batch.id);

    // One dish swapped, the others kept, over the same week.
    claude.next = swapAnswer as never;
    const swapped = await request(app.url).post(`/batch/${batch.id}/swap`).set(auth()).send({ recipe: 0 });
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
    expect(plan.shopping.map((line: { name: string }) => line.name)).toEqual(['Filets de poulet', 'Lentilles corail']);
    expect(await Effect.runPromise(db.$count(tables.batchCook, eq(tables.batchCook.userId, userId)))).toBe(1);

    const confirmed = await request(app.url)
      .post(`/batch/${batch.id}/confirm`)
      .set(auth())
      .set('accept-language', 'fr');
    expect(confirmed.status).toBe(201);

    const planned = await Effect.runPromise(
      db.query.plannedMeal.findMany({ where: { userId }, orderBy: { date: 'asc', mealType: 'asc' } }),
    );
    expect(planned).toHaveLength(4);
    expect(planned.every((meal) => meal.batchId === batch.id)).toBe(true);
    expect(planned[0].note).toContain('Au frigo.');

    const list = await request(app.url).get('/shopping').set(auth());
    const chicken = list.body.items.find((item: { name: string }) => item.name === 'Filets de poulet');
    expect(list.body.items).toHaveLength(2);
    expect(chicken).toMatchObject({
      batchId: batch.id,
      usedFor: 'Poulet rôti',
      alternative: 'escalopes de dinde',
    });

    const current = await request(app.url).get('/batch/current').set(auth());
    expect(current.body.batch.id).toBe(batch.id);

    const removed = await request(app.url).delete(`/batch/${batch.id}`).set(auth());
    expect(removed.status).toBe(204);
    expect(await Effect.runPromise(db.$count(tables.plannedMeal, eq(tables.plannedMeal.userId, userId)))).toBe(0);
    expect(await Effect.runPromise(db.$count(tables.shoppingItem, eq(tables.shoppingItem.userId, userId)))).toBe(2);
  });

  it('keeps only the latest proposal, and starts from scratch once it is thrown away', async () => {
    const { auth, userId } = await freshUser('latest', { withKitchen: true });
    const week = {
      cookDate: after(0),
      people: 1,
      slots: [
        { date: after(1), mealType: 'lunch' },
        { date: after(2), mealType: 'lunch' },
      ],
    };
    await request(app.url).post('/batch').set(auth()).send(week).expect(200);
    const again = await request(app.url).post('/batch').set(auth()).send(week).expect(200);
    const latest = JSON.parse(/event: done\ndata: (.+)/.exec(again.text)![1]).batch;

    expect(
      await Effect.runPromise(
        db.$count(tables.batchCook, and(eq(tables.batchCook.userId, userId), eq(tables.batchCook.confirmed, false))),
      ),
    ).toBe(1);
    const draft = await request(app.url).get('/batch/draft').set(auth());
    expect(draft.body.batch.id).toBe(latest.id);

    await request(app.url).delete(`/batch/${latest.id}`).set(auth()).expect(204);
    const none = await request(app.url).get('/batch/draft').set(auth());
    expect(none.body.batch).toBeNull();
  });

  it('prepares the boxes raw when they cook in the box, in a shorter session', async () => {
    const { auth } = await freshUser('in-box', { withKitchen: true });
    const composed = await request(app.url)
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
