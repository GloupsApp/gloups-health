import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Estimation, TipAnswer } from '@gloups/contracts';
import type { Database } from '../src/db/database';
import { AgentStub } from './agent-stub';

const line = (name: string, quantity: number, kcal: number, proteinG: number) => ({
  name,
  quantity,
  unit: 'g',
  grams: quantity,
  ciqualCode: null,
  hidden: false,
  kcal,
  proteinG,
  carbG: 10,
  fatG: 5,
  fiberG: 1,
  alcoholG: 0,
  alternatives: [],
  confidence: 0.9,
});

const carbonara: Estimation = {
  title: 'Pâtes carbonara',
  mealType: 'dinner',
  items: [
    line('Pâtes cuites', 250, 400, 14),
    {
      ...line('Sauce carbonara', 120, 360, 12),
      alternatives: [{ name: 'Sauce tomate', kcal: 80, proteinG: 2, carbG: 10, fatG: 3, fiberG: 2, alcoholG: 0 }],
    },
    line('Parmesan', 20, 80, 7),
    line('Roquette', 20, 10, 1),
  ],
  uncertainty: 0.1,
  notFood: false,
  scale: '',
};

const tip = (fields: Partial<TipAnswer['tips'][number]>): TipAnswer['tips'][number] => ({
  text: 'Une idée.',
  kind: 'remove',
  line: 1,
  quantity: 0,
  name: '',
  ...fields,
});

describe('tips', () => {
  let app: TestApi;
  let db: Database;
  let claude: AgentStub;
  let accessToken: string;
  let userId: string;
  let mealId: string;
  let itemIds: string[];

  beforeAll(async () => {
    claude = new AgentStub();
    app = await startTestApi(claude);
    db = app.db;

    const signIn = await request(app.url).post('/auth/anonymous').send({ installationId: 'test-tips-1' });
    accessToken = signIn.body.accessToken;
    userId = signIn.body.userId;

    claude.next = carbonara as never;
    const created = await request(app.url)
      .post('/analysis/text')
      .set(auth())
      .send({ text: 'pâtes carbonara', eatenAt: new Date().toISOString() });
    mealId = created.body.meal.id;
    itemIds = created.body.meal.items.map((item: { id: string }) => item.id);
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.installationId, 'test-tips-%')));
      await Effect.runPromise(db.delete(tables.analysisCache));
    });
  });

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });
  const ask = (answer: TipAnswer) => {
    claude.next = answer as never;
    return request(app.url).post(`/meals/${mealId}/tips`).set(auth()).expect(201);
  };

  it('counts what a proposal moves itself, and drops what cannot be done', async () => {
    const response = await ask({
      tips: [
        tip({ text: 'Moitié de sauce.', kind: 'resize', line: 2, quantity: 60 }),
        tip({ kind: 'swap', line: 1, name: 'Riz blanc' }),
        tip({ kind: 'remove', line: 9 }),
      ],
    });

    expect(response.body.tips).toEqual([
      {
        text: 'Moitié de sauce.',
        action: { kind: 'resize', itemId: itemIds[1], quantity: 60 },
        deltaKcal: -180,
        deltaProteinG: -6,
      },
    ]);
  });

  it('keeps quiet about a gesture nobody would notice, or a portion made bigger', async () => {
    const response = await ask({
      tips: [
        tip({ text: 'Sauce tomate plutôt.', kind: 'swap', line: 2, name: 'Sauce tomate' }),
        tip({ kind: 'remove', line: 4 }),
        tip({ kind: 'resize', line: 3, quantity: 30 }),
      ],
    });

    expect(response.body.tips).toHaveLength(1);
    expect(response.body.tips[0]).toMatchObject({ deltaKcal: -280, deltaProteinG: -10 });
  });

  it('says nothing when the model has nothing to say', async () => {
    expect((await ask({ tips: [] })).body.tips).toEqual([]);
  });

  it('applies a proposal without teaching the estimate it was wrong', async () => {
    const resized = await request(app.url)
      .post(`/meals/${mealId}/tips/apply`)
      .set(auth())
      .send({ kind: 'resize', itemId: itemIds[1], quantity: 60 })
      .expect(201);
    expect(resized.body.totalKcal).toBe(850 - 180);

    const swapped = await request(app.url)
      .post(`/meals/${mealId}/tips/apply`)
      .set(auth())
      .send({ kind: 'swap', itemId: itemIds[1], name: 'Sauce tomate' })
      .expect(201);
    expect(swapped.body.items[1].name).toBe('Sauce tomate');

    await request(app.url)
      .post(`/meals/${mealId}/tips/apply`)
      .set(auth())
      .send({ kind: 'remove', itemId: itemIds[3] })
      .expect(201);

    expect(await Effect.runPromise(db.$count(tables.portionFix, eq(tables.portionFix.userId, userId)))).toBe(0);
    expect(await Effect.runPromise(db.$count(tables.correction, eq(tables.correction.userId, userId)))).toBe(0);
  });

  it('refuses a proposal with nothing to apply', async () => {
    await request(app.url)
      .post(`/meals/${mealId}/tips/apply`)
      .set(auth())
      .send({ kind: 'resize', itemId: itemIds[0] })
      .expect(400);
  });
});
