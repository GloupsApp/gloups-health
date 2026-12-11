import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { makeTestApi, testEffect, type TestApi } from './test-api';
import { Effect } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Estimation } from '@gloups/contracts';
import type { Database } from '../src/db/database';
import { AgentStub } from './agent-stub';
import { signIn } from './sign-in';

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

  beforeAll(
    testEffect(function* () {
      claude = new AgentStub();
      claude.next = salad;
      app = yield* makeTestApi({ agent: claude });
      db = app.db;
    }),
  );

  afterAll(
    testEffect(function* () {
      yield* app?.closeEffect(
        Effect.gen(function* () {
          yield* db.delete(tables.user).where(like(tables.user.email, 'test-favorites-%'));
          yield* db.delete(tables.analysisCache);
        }),
      ) ?? Effect.void;
    }),
  );

  /** A synthetic person of its own who ate the Greek salad, so no favourite of another scenario shows. */
  const withSalad = Effect.fnUntraced(function* (label: string) {
    const { accessToken } = (yield* signIn(app.url, `test-favorites-${label}`)).body;
    const auth = () => ({ Authorization: `Bearer ${accessToken}` });
    const created = yield* request(app.url)
      .post('/analysis/text')
      .set(auth())
      .send({ text: 'une salade grecque', eatenAt: '2026-09-10T12:30:00.000Z' });
    return { auth, mealId: created.body.meal.id as string, itemId: created.body.meal.items[0].id as string };
  });

  /** The same, with the whole salad pinned. */
  const withPinnedSalad = Effect.fnUntraced(function* (label: string) {
    const person = yield* withSalad(label);
    yield* request(app.url).post('/favorites').set(person.auth()).send({ mealId: person.mealId }).expect(201);
    return person;
  });

  it(
    'pins a whole meal, lines and all',
    testEffect(function* () {
      const { auth, mealId } = yield* withSalad('whole');
      const pinned = yield* request(app.url).post('/favorites').set(auth()).send({ mealId }).expect(201);

      expect(pinned.body).toMatchObject({ kind: 'meal', title: 'Salade grecque', totalKcal: 123 });
      expect(pinned.body.items).toHaveLength(2);
      expect(pinned.body.sourceMealId).toBe(mealId);
    }),
  );

  it(
    'pins one food of a meal on its own',
    testEffect(function* () {
      const { auth, mealId, itemId } = yield* withSalad('one-food');
      const pinned = yield* request(app.url).post('/favorites').set(auth()).send({ mealId, itemId }).expect(201);

      expect(pinned.body).toMatchObject({ kind: 'food', title: 'Feta', totalKcal: 105 });
      expect(pinned.body.items).toHaveLength(1);
      expect(pinned.body.sourceItemId).toBe(itemId);
    }),
  );

  it(
    'keeps a favourite when the meal it came from is deleted',
    testEffect(function* () {
      const other = yield* signIn(app.url, 'test-favorites-2');
      const theirAuth = { Authorization: `Bearer ${other.body.accessToken}` };

      const meal = yield* request(app.url)
        .post('/analysis/text')
        .set(theirAuth)
        .send({ text: 'une salade grecque du midi' });

      yield* request(app.url).post('/favorites').set(theirAuth).send({ mealId: meal.body.meal.id }).expect(201);

      yield* request(app.url).delete(`/meals/${meal.body.meal.id}`).set(theirAuth).expect(204);

      const left = yield* request(app.url).get('/favorites').set(theirAuth).expect(200);
      expect(left.body).toHaveLength(1);
      expect(left.body[0].items).toHaveLength(2);
    }),
  );

  it(
    'logs a favourite meal with no model and no quota',
    testEffect(function* () {
      const { auth } = yield* withPinnedSalad('log');
      const favorites = yield* request(app.url).get('/favorites').set(auth());
      const favorite = favorites.body.find((one: { kind: string }) => one.kind === 'meal');
      const before = claude.calls;

      const logged = yield* request(app.url)
        .post('/meals')
        .set(auth())
        .send({ title: favorite.title, items: favorite.items })
        .expect(201);

      expect(claude.calls).toBe(before);
      expect(logged.body.meal.title).toBe('Salade grecque');
      expect(logged.body.meal.totalKcal).toBe(123);
    }),
  );

  it(
    'offers the pinned foods first, then what was eaten lately',
    testEffect(function* () {
      const { auth, mealId, itemId } = yield* withSalad('foods');
      yield* request(app.url).post('/favorites').set(auth()).send({ mealId, itemId }).expect(201);
      const foods = yield* request(app.url).get('/foods').set(auth()).expect(200);

      expect(foods.body[0]).toMatchObject({ name: 'Feta', favoriteId: expect.any(String) });
      expect(foods.body.map((food: { name: string }) => food.name)).toContain('Concombre');
      // One line per food, however often it was eaten.
      const names = foods.body.map((food: { name: string }) => food.name);
      expect(new Set(names).size).toBe(names.length);
    }),
  );

  it(
    'narrows the foods to what is being typed',
    testEffect(function* () {
      const { auth } = yield* withSalad('narrow');
      const foods = yield* request(app.url).get('/foods?q=con').set(auth()).expect(200);

      expect(foods.body.map((food: { name: string }) => food.name)).toEqual(['Concombre']);
    }),
  );

  it(
    'retouches a favourite: a new name, fewer lines, the total follows',
    testEffect(function* () {
      const { auth } = yield* withPinnedSalad('retouch');
      const favorites = yield* request(app.url).get('/favorites').set(auth());
      const pinned = favorites.body.find((one: { kind: string }) => one.kind === 'meal');

      const retouched = yield* request(app.url)
        .patch(`/favorites/${pinned.id}`)
        .set(auth())
        .send({ title: 'Ma salade', items: [pinned.items[0]] })
        .expect(200);

      expect(retouched.body.title).toBe('Ma salade');
      expect(retouched.body.items).toHaveLength(1);
      expect(retouched.body.totalKcal).toBe(105);

      yield* request(app.url).patch(`/favorites/${pinned.id}`).set(auth()).send({}).expect(400);
    }),
  );

  it(
    'unpins, and refuses to unpin what belongs to someone else',
    testEffect(function* () {
      const { auth } = yield* withPinnedSalad('unpin');
      const other = yield* signIn(app.url, 'test-favorites-3');

      const favorites = yield* request(app.url).get('/favorites').set(auth());
      const target = favorites.body[0].id;

      yield* request(app.url)
        .delete(`/favorites/${target}`)
        .set({ Authorization: `Bearer ${other.body.accessToken}` })
        .expect(404);

      yield* request(app.url).delete(`/favorites/${target}`).set(auth()).expect(204);

      const left = yield* request(app.url).get('/favorites').set(auth());
      expect(left.body.map((one: { id: string }) => one.id)).not.toContain(target);
    }),
  );
});
