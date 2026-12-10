import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Estimation } from '@gloups/contracts';
import type { Database } from '../src/db/database';
import { AgentStub } from './agent-stub';
import { signInAs } from './sign-in';

const salad: Estimation = {
  title: 'Salade grecque',
  mealType: 'lunch',
  items: [
    {
      name: 'Feta',
      quantity: 40,
      unit: 'g',
      grams: 40,
      ciqualCode: null,
      hidden: false,
      kcal: 105,
      proteinG: 5.6,
      carbG: 1.6,
      fatG: 8.5,
      fiberG: 0,
      alcoholG: 0,
      alternatives: [],
      confidence: 0.8,
    },
    {
      name: 'Concombre',
      quantity: 120,
      unit: 'g',
      grams: 120,
      ciqualCode: null,
      hidden: false,
      kcal: 18,
      proteinG: 0.8,
      carbG: 3.6,
      fatG: 0.1,
      fiberG: 0.6,
      alcoholG: 0,
      alternatives: [],
      confidence: 0.9,
    },
  ],
  uncertainty: 0.12,
  notFood: false,
  scale: '',
};

describe('favorites', () => {
  let app: TestApi;
  let db: Database['Service'];
  let claude: AgentStub;

  beforeAll(async () => {
    claude = new AgentStub();
    claude.next = salad;
    app = await startTestApi(claude);
    db = app.db;
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-favorites-%')));
      await Effect.runPromise(db.delete(tables.analysisCache));
    });
  });

  /** A synthetic person of its own who ate the Greek salad, so no favourite of another scenario shows. */
  async function withSalad(label: string) {
    const { accessToken } = (await signInAs(app.url, `test-favorites-${label}`)).body;
    const auth = () => ({ Authorization: `Bearer ${accessToken}` });
    const created = await request(app.url)
      .post('/analysis/text')
      .set(auth())
      .send({ text: 'une salade grecque', eatenAt: '2026-09-10T12:30:00.000Z' });
    return { auth, mealId: created.body.meal.id as string, itemId: created.body.meal.items[0].id as string };
  }

  /** The same, with the whole salad pinned. */
  async function withPinnedSalad(label: string) {
    const person = await withSalad(label);
    await request(app.url).post('/favorites').set(person.auth()).send({ mealId: person.mealId }).expect(201);
    return person;
  }

  it('pins a whole meal, lines and all', async () => {
    const { auth, mealId } = await withSalad('whole');
    const pinned = await request(app.url).post('/favorites').set(auth()).send({ mealId }).expect(201);

    expect(pinned.body).toMatchObject({ kind: 'meal', title: 'Salade grecque', totalKcal: 123 });
    expect(pinned.body.items).toHaveLength(2);
    expect(pinned.body.sourceMealId).toBe(mealId);
  });

  it('pins one food of a meal on its own', async () => {
    const { auth, mealId, itemId } = await withSalad('one-food');
    const pinned = await request(app.url).post('/favorites').set(auth()).send({ mealId, itemId }).expect(201);

    expect(pinned.body).toMatchObject({ kind: 'food', title: 'Feta', totalKcal: 105 });
    expect(pinned.body.items).toHaveLength(1);
    expect(pinned.body.sourceItemId).toBe(itemId);
  });

  it('keeps a favourite when the meal it came from is deleted', async () => {
    const other = await signInAs(app.url, 'test-favorites-2');
    const theirAuth = { Authorization: `Bearer ${other.body.accessToken}` };

    const meal = await request(app.url)
      .post('/analysis/text')
      .set(theirAuth)
      .send({ text: 'une salade grecque du midi' });

    await request(app.url).post('/favorites').set(theirAuth).send({ mealId: meal.body.meal.id }).expect(201);

    await request(app.url).delete(`/meals/${meal.body.meal.id}`).set(theirAuth).expect(204);

    const left = await request(app.url).get('/favorites').set(theirAuth).expect(200);
    expect(left.body).toHaveLength(1);
    expect(left.body[0].items).toHaveLength(2);
  });

  it('logs a favourite meal with no model and no quota', async () => {
    const { auth } = await withPinnedSalad('log');
    const favorites = await request(app.url).get('/favorites').set(auth());
    const favorite = favorites.body.find((one: { kind: string }) => one.kind === 'meal');
    const before = claude.calls;

    const logged = await request(app.url)
      .post('/meals')
      .set(auth())
      .send({ title: favorite.title, items: favorite.items })
      .expect(201);

    expect(claude.calls).toBe(before);
    expect(logged.body.meal.title).toBe('Salade grecque');
    expect(logged.body.meal.totalKcal).toBe(123);
  });

  it('offers the pinned foods first, then what was eaten lately', async () => {
    const { auth, mealId, itemId } = await withSalad('foods');
    await request(app.url).post('/favorites').set(auth()).send({ mealId, itemId }).expect(201);
    const foods = await request(app.url).get('/foods').set(auth()).expect(200);

    expect(foods.body[0]).toMatchObject({ name: 'Feta', favoriteId: expect.any(String) });
    expect(foods.body.map((food: { name: string }) => food.name)).toContain('Concombre');
    // One line per food, however often it was eaten.
    const names = foods.body.map((food: { name: string }) => food.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('narrows the foods to what is being typed', async () => {
    const { auth } = await withSalad('narrow');
    const foods = await request(app.url).get('/foods?q=con').set(auth()).expect(200);

    expect(foods.body.map((food: { name: string }) => food.name)).toEqual(['Concombre']);
  });

  it('retouches a favourite: a new name, fewer lines, the total follows', async () => {
    const { auth } = await withPinnedSalad('retouch');
    const favorites = await request(app.url).get('/favorites').set(auth());
    const pinned = favorites.body.find((one: { kind: string }) => one.kind === 'meal');

    const retouched = await request(app.url)
      .patch(`/favorites/${pinned.id}`)
      .set(auth())
      .send({ title: 'Ma salade', items: [pinned.items[0]] })
      .expect(200);

    expect(retouched.body.title).toBe('Ma salade');
    expect(retouched.body.items).toHaveLength(1);
    expect(retouched.body.totalKcal).toBe(105);

    await request(app.url).patch(`/favorites/${pinned.id}`).set(auth()).send({}).expect(400);
  });

  it('unpins, and refuses to unpin what belongs to someone else', async () => {
    const { auth } = await withPinnedSalad('unpin');
    const other = await signInAs(app.url, 'test-favorites-3');

    const favorites = await request(app.url).get('/favorites').set(auth());
    const target = favorites.body[0].id;

    await request(app.url)
      .delete(`/favorites/${target}`)
      .set({ Authorization: `Bearer ${other.body.accessToken}` })
      .expect(404);

    await request(app.url).delete(`/favorites/${target}`).set(auth()).expect(204);

    const left = await request(app.url).get('/favorites').set(auth());
    expect(left.body.map((one: { id: string }) => one.id)).not.toContain(target);
  });
});
