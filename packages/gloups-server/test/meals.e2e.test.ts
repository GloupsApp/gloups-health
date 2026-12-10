import { insertMealFixture, requireRow } from './fixtures';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { and, eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { insertMeal } from '../src/logging/infrastructure/meal-records';
import { request } from './http';
import type { Estimation } from '@gloups/contracts';
import type { Database } from '../src/db/database';
import { AgentStub } from './agent-stub';
import { signInAs, emailFor } from './sign-in';

const initial: Estimation = {
  title: 'Poulet curry, riz basmati',
  mealType: 'dinner',
  items: [
    {
      name: 'Riz basmati',
      quantity: 180,
      unit: 'g',
      grams: 180,
      ciqualCode: null,
      hidden: false,
      kcal: 240,
      proteinG: 5,
      carbG: 52,
      fatG: 0.5,
      fiberG: 1.2,
      alcoholG: 0,
      alternatives: [],
      confidence: 0.7,
    },
    {
      name: 'Sauce curry coco',
      quantity: 2,
      unit: 'c. à s.',
      grams: 0,
      ciqualCode: null,
      hidden: false,
      kcal: 128,
      proteinG: 1,
      carbG: 4,
      fatG: 12,
      fiberG: 1.2,
      alcoholG: 0,
      alternatives: [],
      confidence: 0.5,
    },
  ],
  uncertainty: 0.11,
  notFood: false,
  scale: '',
};

/** What the model gives back once told the plate was bigger and had no sauce. */
const corrected: Estimation = {
  title: 'Poulet curry, riz basmati',
  mealType: 'dinner',
  items: [
    {
      name: 'Riz basmati',
      quantity: 270,
      unit: 'g',
      grams: 270,
      ciqualCode: null,
      hidden: false,
      kcal: 360,
      proteinG: 7.5,
      carbG: 78,
      fatG: 0.8,
      fiberG: 1.2,
      alcoholG: 0,
      alternatives: [],
      confidence: 0.9,
    },
  ],
  uncertainty: 0.07,
  notFood: false,
  scale: '',
};

describe('meals', () => {
  let app: TestApi;
  let db: Database['Service'];
  let claude: AgentStub;

  beforeAll(async () => {
    claude = new AgentStub();
    app = await startTestApi(claude);
    db = app.db;
  });

  // Each scenario starts from the usual answer, whatever the one before it asked for.
  beforeEach(() => {
    claude.next = initial;
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-meals-%')));
      await Effect.runPromise(db.delete(tables.analysisCache));
    });
  });

  /** Its own daily quota, so one test cannot starve the next. */
  const freshUser = async (label: string): Promise<string> => {
    const response = await signInAs(app.url, label);
    return response.body.accessToken as string;
  };

  /** A person of its own, with an empty journal, for the scenarios that write rows of their own. */
  const freshPerson = async (label: string) => {
    const { accessToken, userId } = (await signInAs(app.url, label)).body;
    return { userId: userId as string, auth: () => ({ Authorization: `Bearer ${accessToken}` }) };
  };

  /** A person of its own who said they had a chicken curry with rice. */
  const withCurry = async (label: string) => {
    const person = await freshPerson(label);
    claude.next = initial;
    const created = await request(app.url)
      .post('/analysis/text')
      .set(person.auth())
      .send({ text: 'poulet curry et riz', eatenAt: '2026-09-10T19:20:00.000Z' })
      .expect(201);
    return { ...person, mealId: created.body.meal.id as string };
  };

  /** A photographed apple the model was unsure of: it might have been a nectarine. */
  const appleOrNectarine = (userId: string) =>
    Effect.runPromise(
      db.transaction((tx) =>
        insertMeal(
          tx,
          {
            userId,
            eatenAt: new Date('2026-09-10T16:00:00.000Z'),
            mealType: 'snack',
            source: 'photo',
            status: 'analyzed',
            title: 'Une pomme',
            totalKcal: 95,
            kcalLow: 80,
            kcalHigh: 110,
            proteinG: 0.5,
            carbG: 25,
            fatG: 0.3,
            fiberG: 4.4,
          },
          [
            {
              name: 'Pomme',
              quantity: 1,
              unit: 'pièce',
              grams: 0,
              hidden: false,
              kcal: 95,
              proteinG: 0.5,
              carbG: 25,
              fatG: 0.3,
              fiberG: 4.4,
              alternatives: [{ name: 'Nectarine', kcal: 63, proteinG: 1.5, carbG: 15, fatG: 0.5, fiberG: 2.4 }],
              confidence: 0.55,
              position: 0,
            },
          ],
        ),
      ),
    );

  /** The same breakfast eaten on two mornings, which makes it a habit. */
  const eatenTwice = async (userId: string, title: string) => {
    for (const day of ['2026-09-03', '2026-09-04']) {
      await insertMealFixture(
        db,
        {
          userId,
          eatenAt: new Date(`${day}T08:00:00.000Z`),
          mealType: 'breakfast',
          source: 'text',
          status: 'analyzed',
          title,
          totalKcal: 188,
          kcalLow: 188,
          kcalHigh: 188,
        },
        [
          {
            name: 'Chocolat en poudre',
            quantity: 20,
            unit: 'g',
            grams: 20,
            hidden: false,
            kcal: 78,
            proteinG: 2,
            carbG: 16,
            fatG: 1,
            fiberG: 1.5,
            alcoholG: 0,
            alternatives: [],
            confidence: 1,
            position: 0,
          },
        ],
      );
    }
  };

  it('reads a meal back with its items', async () => {
    const { auth, mealId } = await withCurry('test-meals-read');
    const response = await request(app.url).get(`/meals/${mealId}`).set(auth()).expect(200);

    expect(response.body.totalKcal).toBe(368);
    expect(response.body.items).toHaveLength(2);
  });

  it('moves a meal to another slot without calling the model', async () => {
    const { auth, mealId } = await withCurry('test-meals-move');
    const before = claude.calls;
    const response = await request(app.url)
      .patch(`/meals/${mealId}`)
      .set(auth())
      .send({ mealType: 'lunch' })
      .expect(200);

    expect(response.body.mealType).toBe('lunch');
    expect(claude.calls).toBe(before);
  });

  it('rewrites the meal from a sentence and replaces its items', async () => {
    const { auth, mealId } = await withCurry('test-meals-rewrite');
    claude.next = corrected;

    const response = await request(app.url)
      .post(`/meals/${mealId}/correct`)
      .set(auth())
      .send({ text: "l'assiette était bien plus grosse, et sans la sauce" })
      .expect(201);

    expect(response.body.meal.items).toHaveLength(1);
    expect(response.body.meal.items[0].quantity).toBe(270);
    expect(response.body.meal.totalKcal).toBe(360);
    expect(response.body.meal.kcalLow).toBe(335);
    // The meal is the sum of its lines, fibre and alcohol included.
    expect(response.body.meal.items[0].fiberG).toBe(1.2);
    expect(response.body.meal.fiberG).toBe(1.2);
    expect(response.body.meal.alcoholG).toBe(0);
    // A meal told in words has no plate to show.
    expect(claude.lastImage).toBeUndefined();
  });

  it('shows the model the plate when the meal being corrected has one', async () => {
    const token = await freshUser('test-meals-photo');
    const photo = Buffer.alloc(96, 7).toString('base64');
    claude.next = initial;

    const analysed = await request(app.url)
      .post('/analysis/photo-blocking')
      .set('Authorization', `Bearer ${token}`)
      .send({ image: photo, mediaType: 'image/jpeg', eatenAt: '2026-09-10T12:30:00.000Z' })
      .expect(201);

    claude.next = corrected;
    await request(app.url)
      .post(`/meals/${analysed.body.meal.id}/correct`)
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'il y avait aussi du pain' })
      .expect(201);

    expect(claude.lastImage).toEqual({ base64: photo, mediaType: 'image/jpeg' });
    expect(claude.lastPrompt).toContain('La photo du repas est jointe');
  });

  it('keeps the correction so later estimations can learn from it', async () => {
    const { auth, mealId } = await withCurry('test-meals-correction');
    claude.next = corrected;
    await request(app.url)
      .post(`/meals/${mealId}/correct`)
      .set(auth())
      .send({ text: "l'assiette était bien plus grosse, et sans la sauce" })
      .expect(201);

    const stored = await Effect.runPromise(db.query.correction.findMany({ where: { mealId } }));
    expect(stored).toHaveLength(1);
    expect(stored[0].text).toContain('sans la sauce');
  });

  it('deletes a meal', async () => {
    const { auth, mealId } = await withCurry('test-meals-delete');
    await request(app.url).delete(`/meals/${mealId}`).set(auth()).expect(204);
    await request(app.url).get(`/meals/${mealId}`).set(auth()).expect(404);
  });

  it('refuses to touch a meal that belongs to someone else', async () => {
    const { auth } = await freshPerson('test-meals-touch');
    const other = await signInAs(app.url, 'test-meals-2');

    const theirMeal = await request(app.url)
      .post('/analysis/text')
      .set('Authorization', `Bearer ${other.body.accessToken}`)
      .send({ text: 'une salade de chevre chaud' });

    await request(app.url).delete(`/meals/${theirMeal.body.meal.id}`).set(auth()).expect(404);
  });

  it('has no photo for a meal that came from a sentence', async () => {
    const fresh = await freshUser('test-meals-no-photo');
    const meal = await request(app.url)
      .post('/analysis/text')
      .set({ Authorization: `Bearer ${fresh}` })
      .send({ text: 'une orange' });

    expect(meal.body.meal.hasPhoto).toBe(false);
    await request(app.url)
      .get(`/meals/${meal.body.meal.id}/photo`)
      .set({ Authorization: `Bearer ${fresh}` })
      .expect(404);
  });

  it('refuses to serve a photo from someone else meal', async () => {
    const { auth } = await freshPerson('test-meals-their-photo');
    const other = await signInAs(app.url, 'test-meals-3');

    const theirMeal = await request(app.url)
      .post('/analysis/text')
      .set('Authorization', `Bearer ${other.body.accessToken}`)
      .send({ text: 'un kiwi' });

    await request(app.url).get(`/meals/${theirMeal.body.meal.id}/photo`).set(auth()).expect(404);
  });

  it('rejects an empty patch', async () => {
    const fresh = await freshUser('test-meals-patch');
    const meal = await request(app.url)
      .post('/analysis/text')
      .set({ Authorization: `Bearer ${fresh}` })
      .send({ text: 'un yaourt nature' });

    await request(app.url)
      .patch(`/meals/${meal.body.meal.id}`)
      .set({ Authorization: `Bearer ${fresh}` })
      .send({})
      .expect(400);
  });

  it('takes the other food the model offered, and keeps the way back', async () => {
    const { userId, auth } = await freshPerson('test-meals-swap');
    const created = await appleOrNectarine(userId);

    const swapped = await request(app.url)
      .post(`/meals/${created.id}/items/${created.items[0].id}/swap`)
      .set(auth())
      .send({ name: 'Nectarine' })
      .expect(201);

    expect(swapped.body.items[0].name).toBe('Nectarine');
    expect(swapped.body.totalKcal).toBe(63);
    expect(swapped.body.fiberG).toBe(2.4);
    // The range follows the total rather than staying on the old food.
    expect(swapped.body.kcalHigh).toBeLessThan(110);
    expect(swapped.body.items[0].alternatives).toEqual([
      { name: 'Pomme', kcal: 95, proteinG: 0.5, carbG: 25, fatG: 0.3, fiberG: 4.4, alcoholG: 0 },
    ]);

    // No model call: the swap carried its own values.
    const before = claude.calls;
    await request(app.url)
      .post(`/meals/${created.id}/items/${created.items[0].id}/swap`)
      .set(auth())
      .send({ name: 'Pomme' })
      .expect(201);
    expect(claude.calls).toBe(before);
  });

  it('takes the alcohol away with the drink it belonged to', async () => {
    const { userId, auth } = await freshPerson('test-meals-alcohol');
    const created = await Effect.runPromise(
      db.transaction((tx) =>
        insertMeal(
          tx,
          {
            userId,
            eatenAt: new Date('2026-09-10T19:00:00.000Z'),
            mealType: 'dinner',
            source: 'photo',
            status: 'analyzed',
            title: 'Une bière',
            totalKcal: 100,
            kcalLow: 90,
            kcalHigh: 110,
            proteinG: 0.8,
            carbG: 8,
            fatG: 0,
            fiberG: 0,
            alcoholG: 10,
          },
          [
            {
              name: 'Bière blonde',
              quantity: 250,
              unit: 'ml',
              grams: 250,
              hidden: false,
              kcal: 100,
              proteinG: 0.8,
              carbG: 8,
              fatG: 0,
              fiberG: 0,
              alcoholG: 10,
              alternatives: [
                { name: 'Thé glacé non sucré', kcal: 0, proteinG: 0, carbG: 0, fatG: 0, fiberG: 0, alcoholG: 0 },
              ],
              confidence: 0.5,
              position: 0,
            },
          ],
        ),
      ),
    );

    const swapped = await request(app.url)
      .post(`/meals/${created.id}/items/${created.items[0].id}/swap`)
      .set(auth())
      .send({ name: 'Thé glacé non sucré' })
      .expect(201);

    expect(swapped.body.items[0].alcoholG).toBe(0);
    expect(swapped.body.alcoholG).toBe(0);
    // And the way back still knows what the beer carried.
    expect(swapped.body.items[0].alternatives).toEqual([
      { name: 'Bière blonde', kcal: 100, proteinG: 0.8, carbG: 8, fatG: 0, fiberG: 0, alcoholG: 10 },
    ]);
  });

  it('gives each photo its own meal, with its own shot', async () => {
    const fresh = await freshUser('test-meals-two-photos');
    const image = Buffer.from('a'.repeat(200)).toString('base64');

    const plate = await request(app.url)
      .post('/analysis/photo-blocking')
      .set({ Authorization: `Bearer ${fresh}` })
      .send({ image, eatenAt: '2026-09-08T12:40:00.000Z' })
      .expect(201);

    const dessert = await request(app.url)
      .post('/analysis/photo-blocking')
      .set({ Authorization: `Bearer ${fresh}` })
      .send({ image: Buffer.from('b'.repeat(200)).toString('base64'), eatenAt: '2026-09-08T13:05:00.000Z' })
      .expect(201);

    expect(dessert.body.meal.id).not.toBe(plate.body.meal.id);
    expect(dessert.body.meal.photos).toHaveLength(1);

    await request(app.url)
      .get(`/meals/${dessert.body.meal.id}/photos/${dessert.body.meal.photos[0].id}`)
      .set({ Authorization: `Bearer ${fresh}` })
      .expect(200);
  });

  it('counts a line nobody can name at its estimate, and only takes the flag off once vouched for', async () => {
    const { userId, auth } = await freshPerson('test-meals-unsure');
    const created = await Effect.runPromise(
      db.transaction((tx) =>
        insertMeal(
          tx,
          {
            userId,
            eatenAt: new Date('2026-09-10T12:30:00.000Z'),
            mealType: 'lunch',
            source: 'photo',
            status: 'analyzed',
            title: 'Une pomme et un verre',
            totalKcal: 95,
            kcalLow: 80,
            kcalHigh: 110,
            proteinG: 0.5,
            carbG: 25,
            fatG: 0.3,
            fiberG: 4.4,
          },
          [
            {
              name: 'Pomme',
              quantity: 1,
              unit: 'pièce',
              grams: 180,
              hidden: false,
              kcal: 95,
              proteinG: 0.5,
              carbG: 25,
              fatG: 0.3,
              fiberG: 4.4,
              alternatives: [],
              confidence: 0.8,
              position: 0,
            },
            {
              name: 'Jus de pomme',
              quantity: 250,
              unit: 'ml',
              grams: 255,
              hidden: false,
              kcal: 125,
              proteinG: 0,
              carbG: 30,
              fatG: 0,
              fiberG: 0,
              alternatives: [],
              confidence: 0.3,
              position: 1,
            },
          ],
        ),
      ),
    );

    // Editing the apple recomputes the meal, the unsure glass included.
    const resized = await request(app.url)
      .patch(`/meals/${created.id}/items/${created.items[0].id}`)
      .set(auth())
      .send({ quantity: 2 })
      .expect(200);
    expect(resized.body.totalKcal).toBe(315);

    const confirmed = await request(app.url)
      .post(`/meals/${created.id}/items/${created.items[1].id}/confirm`)
      .set(auth())
      .expect(201);

    expect(confirmed.body.totalKcal).toBe(315);
    expect(confirmed.body.items[1].confidence).toBe(1);
  });

  it('remembers, in words, what the glass really held', async () => {
    const { userId, auth } = await freshPerson('test-meals-remembered');
    const created = await appleOrNectarine(userId);
    for (const name of ['Nectarine', 'Pomme']) {
      await request(app.url)
        .post(`/meals/${created.id}/items/${created.items[0].id}/swap`)
        .set(auth())
        .send({ name })
        .expect(201);
    }
    // Both directions were taken above, and both are worth remembering.
    const said = await Effect.runPromise(
      db.query.correction.findMany({
        where: { userId, text: { like: 'Ce qui ressemblait%' } },
        columns: { text: true },
      }),
    );
    expect(said.map((one) => one.text)).toEqual(
      expect.arrayContaining([
        'Ce qui ressemblait à « Pomme » était en fait « Nectarine ».',
        'Ce qui ressemblait à « Nectarine » était en fait « Pomme ».',
      ]),
    );
  });

  it('refuses a food the model never offered', async () => {
    const { userId, auth } = await freshPerson('test-meals-never-offered');
    await appleOrNectarine(userId);
    const meal = await Effect.runPromise(
      Effect.map(db.query.meal.findFirst({ where: { userId }, with: { items: true } }), requireRow),
    );

    await request(app.url)
      .post(`/meals/${meal.id}/items/${meal.items[0].id}/swap`)
      .set(auth())
      .send({ name: 'Foie gras' })
      .expect(404);
  });

  it('surfaces what this person eats again and again, most repeated first', async () => {
    const { userId, auth } = await freshPerson('test-meals-frequent');
    await eatenTwice(userId, 'Chocolat chaud');

    const response = await request(app.url).get('/meals/frequent').set(auth()).expect(200);

    expect(response.body[0]).toMatchObject({ title: 'Chocolat chaud', times: 2 });
    // A meal eaten once is not a habit.
    expect(response.body.every((meal: { times: number }) => meal.times > 1)).toBe(true);
  });

  it('repeats a meal onto now without asking the model', async () => {
    const { userId, auth } = await freshPerson('test-meals-repeat');
    await eatenTwice(userId, 'Chocolat chaud');
    const frequent = await request(app.url).get('/meals/frequent').set(auth());
    const before = claude.calls;

    const copy = await request(app.url)
      .post(`/meals/${frequent.body[0].id}/repeat`)
      .set(auth())
      .send({ mealType: 'breakfast' })
      .expect(201);

    expect(claude.calls).toBe(before);
    expect(copy.body.title).toBe('Chocolat chaud');
    // The moment asked for, whatever the hour of the test run.
    expect(copy.body.mealType).toBe('breakfast');
    expect(copy.body.items).toHaveLength(1);
    expect(copy.body.totalKcal).toBe(188);
    // Onto today, not onto the day it was copied from.
    expect(new Date(copy.body.eatenAt).getFullYear()).toBe(new Date().getFullYear());
  });

  it('narrows the habits to one moment, and refuses a moment that does not exist', async () => {
    const { userId, auth } = await freshPerson('test-meals-moment');
    await Effect.runPromise(
      db.insert(tables.meal).values(
        [1, 2].map((days) => ({
          userId,
          eatenAt: new Date(Date.now() - days * 86_400_000),
          mealType: 'snack' as const,
          source: 'text' as const,
          status: 'analyzed' as const,
          title: 'Pomme du goûter',
          totalKcal: 80,
        })),
      ),
    );

    const titles = async (mealType: string) =>
      (await request(app.url).get(`/meals/frequent?mealType=${mealType}`).set(auth()).expect(200)).body.map(
        (meal: { title: string }) => meal.title,
      );

    expect(await titles('snack')).toContain('Pomme du goûter');
    expect(await titles('dinner')).not.toContain('Pomme du goûter');
    await request(app.url).get('/meals/frequent?mealType=brunch').set(auth()).expect(400);
  });

  it('resizes a portion by arithmetic, never by asking the model', async () => {
    const { userId, auth } = await freshPerson('test-meals-resize');
    await eatenTwice(userId, 'Chocolat chaud');
    const meal = await Effect.runPromise(
      Effect.map(
        db.query.meal.findFirst({ where: { userId, title: 'Chocolat chaud' }, with: { items: true } }),
        requireRow,
      ),
    );
    const before = claude.calls;

    const resized = await request(app.url)
      .patch(`/meals/${meal.id}/items/${meal.items[0].id}`)
      .set(auth())
      .send({ quantity: 30 })
      .expect(200);

    expect(claude.calls).toBe(before);
    // Twenty grams at 78 kcal, so thirty is 117.
    expect(resized.body.items[0].quantity).toBe(30);
    expect(resized.body.items[0].kcal).toBe(117);
    expect(resized.body.totalKcal).toBe(117);
    expect(resized.body.proteinG).toBe(3);
  });

  it('says a portion in another unit without touching the calories', async () => {
    const fresh = await freshUser('test-meals-unit');
    const meal = await request(app.url)
      .post('/meals')
      .set({ Authorization: `Bearer ${fresh}` })
      .send({
        items: [
          {
            name: 'Chocolat noir',
            quantity: 30,
            unit: 'g',
            grams: 30,
            ciqualCode: null,
            hidden: false,
            kcal: 180,
            proteinG: 2,
            carbG: 14,
            fatG: 13,
            fiberG: 3,
            alcoholG: 0,
          },
        ],
      });

    const said = await request(app.url)
      .patch(`/meals/${meal.body.meal.id}/items/${meal.body.meal.items[0].id}`)
      .set({ Authorization: `Bearer ${fresh}` })
      .send({ quantity: 3, unit: 'carreau' })
      .expect(200);

    // The same chocolate said another way: three squares, the same 180 kcal.
    expect(said.body.items[0]).toMatchObject({ quantity: 3, unit: 'carreau', grams: 30, kcal: 180 });

    // From there it scales again: four squares are a third more than three.
    const more = await request(app.url)
      .patch(`/meals/${meal.body.meal.id}/items/${meal.body.meal.items[0].id}`)
      .set({ Authorization: `Bearer ${fresh}` })
      .send({ quantity: 4, unit: 'carreau' })
      .expect(200);

    expect(more.body.items[0].kcal).toBe(240);
  });

  it('adds a food from known values without spending an analysis', async () => {
    claude.next = initial;
    const fresh = await freshUser('test-meals-add-known');
    const meal = await request(app.url)
      .post('/analysis/text')
      .set({ Authorization: `Bearer ${fresh}` })
      .send({ text: 'un bol de riz' });
    const before = claude.calls;

    const added = await request(app.url)
      .post(`/meals/${meal.body.meal.id}/items`)
      .set({ Authorization: `Bearer ${fresh}` })
      .send({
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
          },
        ],
      })
      .expect(201);

    expect(claude.calls).toBe(before);
    expect(added.body.meal.items).toHaveLength(3);
    expect(added.body.meal.items[2].name).toBe('Feta');
    expect(added.body.meal.totalKcal).toBe(meal.body.meal.totalKcal + 105);
    // Nothing was estimated, so nothing was spent.
    expect(added.body.quota.remaining).toBe(meal.body.quota.remaining);
  });

  it('adds a food from a sentence, and that one costs an analysis', async () => {
    claude.next = initial;
    const fresh = await freshUser('test-meals-add-said');
    const meal = await request(app.url)
      .post('/analysis/text')
      .set({ Authorization: `Bearer ${fresh}` })
      .send({ text: 'une salade verte' });

    claude.next = {
      title: 'Naan',
      mealType: 'dinner',
      items: [
        {
          name: 'Naan',
          quantity: 1,
          unit: 'pièce',
          grams: 0,
          ciqualCode: null,
          hidden: false,
          kcal: 262,
          proteinG: 7,
          carbG: 45,
          fatG: 5,
          fiberG: 2,
          alcoholG: 0,
          alternatives: [],
          confidence: 0.8,
        },
      ],
      uncertainty: 0.12,
      notFood: false,
      scale: '',
    };

    const added = await request(app.url)
      .post(`/meals/${meal.body.meal.id}/items`)
      .set({ Authorization: `Bearer ${fresh}` })
      .send({ text: 'un naan' })
      .expect(201);

    expect(added.body.meal.items.at(-1).name).toBe('Naan');
    expect(added.body.quota.remaining).toBe(meal.body.quota.remaining - 1);
  });

  it('drops a food the estimation invented, but never the last one', async () => {
    claude.next = initial;
    const fresh = await freshUser('test-meals-remove');
    const meal = await request(app.url)
      .post('/analysis/text')
      .set({ Authorization: `Bearer ${fresh}` })
      .send({ text: 'poulet curry et riz' });
    const items = meal.body.meal.items;

    const left = await request(app.url)
      .delete(`/meals/${meal.body.meal.id}/items/${items[1].id}`)
      .set({ Authorization: `Bearer ${fresh}` })
      .expect(200);

    expect(left.body.items).toHaveLength(1);
    expect(left.body.totalKcal).toBe(items[0].kcal);

    await request(app.url)
      .delete(`/meals/${meal.body.meal.id}/items/${items[0].id}`)
      .set({ Authorization: `Bearer ${fresh}` })
      .expect(400);
  });

  it('logs a meal nobody estimated, with no range and no model', async () => {
    const fresh = await freshUser('test-meals-manual');
    const before = claude.calls;

    const created = await request(app.url)
      .post('/meals')
      .set({ Authorization: `Bearer ${fresh}` })
      .send({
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
          },
          {
            name: 'Pain',
            quantity: 2,
            unit: 'tranche',
            grams: 0,
            ciqualCode: null,
            hidden: false,
            kcal: 160,
            proteinG: 5,
            carbG: 30,
            fatG: 1,
            fiberG: 2.4,
            alcoholG: 0,
          },
        ],
      })
      .expect(201);

    expect(claude.calls).toBe(before);
    expect(created.body.meal.title).toBe('Feta');
    expect(created.body.meal.source).toBe('manual');
    expect(created.body.meal.totalKcal).toBe(265);
    // Declared values carry no uncertainty, so there is no range to show.
    expect(created.body.meal.kcalLow).toBe(265);
    expect(created.body.meal.kcalHigh).toBe(265);
    expect(created.body.meal.fiberG).toBe(2.4);
  });

  describe('one occasion, however many analyses', () => {
    const lunch: Estimation = {
      title: 'Œuf au plat, patate douce, féta',
      mealType: 'lunch',
      items: [
        {
          name: 'Œuf au plat',
          quantity: 2,
          unit: 'pièce',
          grams: 0,
          ciqualCode: null,
          hidden: false,
          kcal: 180,
          proteinG: 13,
          carbG: 1,
          fatG: 14,
          fiberG: 0,
          alcoholG: 0,
          alternatives: [],
          confidence: 0.8,
        },
        {
          name: 'Patate douce',
          quantity: 150,
          unit: 'g',
          grams: 150,
          ciqualCode: null,
          hidden: false,
          kcal: 130,
          proteinG: 2,
          carbG: 30,
          fatG: 0.2,
          fiberG: 4.5,
          alcoholG: 0,
          alternatives: [],
          confidence: 0.8,
        },
      ],
      uncertainty: 0.1,
      notFood: false,
      scale: '',
    };
    const dessert: Estimation = {
      title: 'Glace vanille',
      mealType: 'snack',
      items: [
        {
          name: 'Glace vanille',
          quantity: 1,
          unit: 'pièce',
          grams: 0,
          ciqualCode: null,
          hidden: false,
          kcal: 250,
          proteinG: 4,
          carbG: 30,
          fatG: 12,
          fiberG: 0.5,
          alcoholG: 0,
          alternatives: [],
          confidence: 0.7,
        },
      ],
      uncertainty: 0.15,
      notFood: false,
      scale: '',
    };
    const breakfast: Estimation = {
      title: 'Chocolat chaud',
      mealType: 'breakfast',
      items: [
        {
          name: 'Chocolat chaud',
          quantity: 250,
          unit: 'ml',
          grams: 250,
          ciqualCode: null,
          hidden: false,
          kcal: 140,
          proteinG: 7,
          carbG: 20,
          fatG: 4,
          fiberG: 1,
          alcoholG: 0,
          alternatives: [],
          confidence: 0.9,
        },
      ],
      uncertainty: 0.1,
      notFood: false,
      scale: '',
    };

    const log = async (token: string, text: string, at: string, estimation: Estimation) => {
      claude.next = estimation;
      return request(app.url)
        .post('/analysis/text')
        .set({ Authorization: `Bearer ${token}` })
        .send({ text, eatenAt: at })
        .expect(201);
    };

    it('makes a meal of each analysis, in the moment its food belongs to', async () => {
      const fresh = await freshUser('test-meals-dessert');
      await log(fresh, 'oeuf patate douce feta ce midi', '2026-09-08T11:20:00.000Z', lunch);
      const after = await log(fresh, 'une glace juste apres', '2026-09-08T11:29:00.000Z', dessert);

      expect(after.body.meal.title).toBe('Glace vanille');
      expect(after.body.meal.mealType).toBe('snack');
      expect(after.body.meal.items).toHaveLength(1);

      const day = await request(app.url)
        .get('/days/2026-09-08')
        .set({ Authorization: `Bearer ${fresh}` });
      // Two meals, grouped by moment on the screen rather than in the database.
      expect(day.body.meals).toHaveLength(2);
      expect(day.body.consumedKcal).toBe(560);
    });

    it('keeps a breakfast typed in after lunch in the morning', async () => {
      const fresh = await freshUser('test-meals-late-breakfast');
      await log(fresh, 'oeuf patate douce feta', '2026-09-08T11:20:00.000Z', lunch);
      const late = await log(fresh, 'mon chocolat chaud de ce matin', '2026-09-08T11:40:00.000Z', breakfast);

      expect(late.body.meal.mealType).toBe('breakfast');
      // Filed in the morning it belongs to, not at the hour it was typed.
      expect(new Date(late.body.meal.eatenAt).getHours()).toBeLessThan(11);
    });

    it('refuses to split a meal into nothing', async () => {
      const fresh = await freshUser('test-meals-split-all');
      const midday = await log(fresh, 'oeuf patate douce feta seul', '2026-09-08T11:20:00.000Z', lunch);

      await request(app.url)
        .post(`/meals/${midday.body.meal.id}/split`)
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ itemIds: midday.body.meal.items.map((item: { id: string }) => item.id) })
        .expect(400);
    });

    it('argues with what the photo measured against, and moves the whole meal', async () => {
      const fresh = await freshUser('test-meals-scale');
      const seen = await log(fresh, 'une assiette prise en photo', '2026-09-08T12:00:00.000Z', {
        ...lunch,
        scale: 'assiette de 26 cm',
      });
      expect(seen.body.meal.scale).toBe('assiette de 26 cm');
      expect(seen.body.meal.scaleFactor).toBe(1);

      const smaller = await request(app.url)
        .post(`/meals/${seen.body.meal.id}/scale`)
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ size: 'smaller' })
        .expect(201);

      // Each line takes 0.72 of itself, and the meal is still their sum:
      // 180 becomes 130, 130 becomes 94.
      expect(smaller.body.items[0].kcal).toBe(130);
      expect(smaller.body.items[1].kcal).toBe(94);
      expect(smaller.body.totalKcal).toBe(224);
      expect(smaller.body.scaleFactor).toBeCloseTo(0.72);

      // The factor is absolute rather than compounding, so going back lands
      // where it started, give or take what rounding whole calories costs.
      const again = await request(app.url)
        .post(`/meals/${seen.body.meal.id}/scale`)
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ size: 'asIs' })
        .expect(201);
      expect(again.body.totalKcal).toBeGreaterThanOrEqual(308);
      expect(again.body.totalKcal).toBeLessThanOrEqual(312);
      expect(again.body.scaleFactor).toBe(1);
    });

    it('has nothing to argue with when no photo measured anything', async () => {
      const fresh = await freshUser('test-meals-no-scale');
      const typed = await log(fresh, 'un yaourt nature tout simple', '2026-09-08T12:00:00.000Z', lunch);

      await request(app.url)
        .post(`/meals/${typed.body.meal.id}/scale`)
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ size: 'smaller' })
        .expect(400);
    });

    it('learns the portion from what was put right, and says so next time', async () => {
      const fresh = await freshUser('test-meals-learning');

      // Twice the same correction on the same food: 200 g said, 150 g served.
      for (const [text, at] of [
        ['une patate douce au four ce midi', '2026-09-06T11:00:00.000Z'],
        ['de la patate douce au four a midi', '2026-09-07T11:00:00.000Z'],
      ] as const) {
        const meal = await log(fresh, text, at, {
          ...lunch,
          items: [
            {
              name: 'Patate douce',
              quantity: 200,
              unit: 'g',
              grams: 200,
              ciqualCode: null,
              hidden: false,
              kcal: 180,
              proteinG: 3,
              carbG: 41,
              fatG: 0.3,
              fiberG: 6,
              alcoholG: 0,
              alternatives: [],
              confidence: 0.7,
            },
          ],
        });

        await request(app.url)
          .patch(`/meals/${meal.body.meal.id}/items/${meal.body.meal.items[0].id}`)
          .set({ Authorization: `Bearer ${fresh}` })
          .send({ quantity: 150 })
          .expect(200);
      }

      await log(fresh, 'encore de la patate douce rotie', '2026-09-08T11:00:00.000Z', lunch);

      expect(claude.lastPrompt).toContain("Ce qu'elle sert vraiment");
      expect(claude.lastPrompt).toContain('Patate douce: 150 g chez elle');
    });

    it('takes the assumed cooking fat out when the plate was steamed', async () => {
      const fresh = await freshUser('test-meals-cooking');
      const seen = await log(fresh, 'des legumes et un peu de riz', '2026-09-08T12:00:00.000Z', {
        ...lunch,
        items: [
          ...lunch.items,
          {
            name: 'Huile de cuisson',
            quantity: 1,
            unit: 'c. à s.',
            grams: 10,
            ciqualCode: null,
            hidden: true,
            kcal: 90,
            proteinG: 0,
            carbG: 0,
            fatG: 10,
            fiberG: 0,
            alcoholG: 0,
            alternatives: [],
            confidence: 0.5,
          },
        ],
      });
      expect(seen.body.meal.items.filter((item: { hidden: boolean }) => item.hidden)).toHaveLength(1);
      expect(seen.body.meal.totalKcal).toBe(400);

      const steamed = await request(app.url)
        .post(`/meals/${seen.body.meal.id}/cooking`)
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ fat: false })
        .expect(201);

      expect(steamed.body.items).toHaveLength(2);
      expect(steamed.body.totalKcal).toBe(310);
      // Taken out is a correction, and it is kept as one.
      expect(
        await Effect.runPromise(
          db.$count(
            tables.portionFix,
            and(eq(tables.portionFix.name, 'Huile de cuisson'), eq(tables.portionFix.realQuantity, 0)),
          ),
        ),
      ).toBe(1);
    });

    it('keeps the cooking fat, no longer as a guess, when the pan was real', async () => {
      const fresh = await freshUser('test-meals-fried');
      const seen = await log(fresh, 'des oeufs au plat bien dores', '2026-09-08T12:00:00.000Z', {
        ...lunch,
        items: [
          ...lunch.items,
          {
            name: 'Huile de cuisson',
            quantity: 1,
            unit: 'c. à s.',
            grams: 10,
            ciqualCode: null,
            hidden: true,
            kcal: 90,
            proteinG: 0,
            carbG: 0,
            fatG: 10,
            fiberG: 0,
            alcoholG: 0,
            alternatives: [],
            confidence: 0.5,
          },
        ],
      });

      const fried = await request(app.url)
        .post(`/meals/${seen.body.meal.id}/cooking`)
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ fat: true })
        .expect(201);

      expect(fried.body.items).toHaveLength(3);
      expect(fried.body.items.every((item: { hidden: boolean }) => !item.hidden)).toBe(true);
    });

    it('counts only what was eaten when some was left', async () => {
      const fresh = await freshUser('test-meals-leftovers');
      const served = await log(fresh, 'une grosse assiette', '2026-09-08T12:00:00.000Z', lunch);

      const half = await request(app.url)
        .post(`/meals/${served.body.meal.id}/eaten`)
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ share: 'halfLeft' })
        .expect(201);

      expect(half.body.eatenShare).toBe(0.5);
      expect(half.body.totalKcal).toBe(155);
      expect(half.body.items[0].quantity).toBe(1);

      // Absolute, like the scale: saying it again does not halve it again.
      const stillHalf = await request(app.url)
        .post(`/meals/${served.body.meal.id}/eaten`)
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ share: 'halfLeft' })
        .expect(201);
      expect(stillHalf.body.totalKcal).toBe(155);

      const all = await request(app.url)
        .post(`/meals/${served.body.meal.id}/eaten`)
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ share: 'all' })
        .expect(201);
      expect(all.body.totalKcal).toBe(310);
    });

    it('keeps the photo on a plate resized or half eaten', async () => {
      const fresh = await freshUser('test-meals-resized-photo');
      claude.next = { ...lunch, scale: 'assiette de 26 cm' };
      const seen = await request(app.url)
        .post('/analysis/photo-blocking')
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ image: Buffer.from('c'.repeat(200)).toString('base64'), eatenAt: '2026-09-08T12:00:00.000Z' })
        .expect(201);
      expect(seen.body.meal.photos).toHaveLength(1);

      const smaller = await request(app.url)
        .post(`/meals/${seen.body.meal.id}/scale`)
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ size: 'smaller' })
        .expect(201);
      expect(smaller.body.photos).toEqual(seen.body.meal.photos);
      const names = (items: { name: string }[]) => items.map((item) => item.name);
      expect(names(smaller.body.items)).toEqual(names(seen.body.meal.items));

      const half = await request(app.url)
        .post(`/meals/${seen.body.meal.id}/eaten`)
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ share: 'halfLeft' })
        .expect(201);
      expect(half.body.photos).toEqual(seen.body.meal.photos);
    });

    it('takes the figures from the table when a line is matched to it', async () => {
      const fresh = await freshUser('test-meals-ciqual');
      const rice = await log(fresh, 'du riz blanc cuit', '2026-09-08T12:00:00.000Z', {
        ...lunch,
        items: [
          // The model says 300 kcal for 100 g of cooked rice; Ciqual says 145.
          {
            name: 'Riz blanc cuit',
            quantity: 100,
            unit: 'g',
            grams: 100,
            ciqualCode: 9104,
            hidden: false,
            kcal: 300,
            proteinG: 9,
            carbG: 60,
            fatG: 3,
            fiberG: 3,
            alcoholG: 0,
            alternatives: [],
            confidence: 0.8,
          },
        ],
      });

      expect(rice.body.meal.items[0].kcal).toBe(145);
      expect(rice.body.meal.items[0].carbG).toBeCloseTo(31.8);
      expect(rice.body.meal.totalKcal).toBe(145);
    });

    it('makes no meal out of a sentence with no food in it, and spends nothing', async () => {
      const fresh = await freshUser('test-meals-nofood');
      claude.next = { ...lunch, notFood: true, items: [{ ...lunch.items[0], kcal: 0 }] };

      await request(app.url)
        .post('/analysis/text')
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ text: 'bonjour, il fait beau', eatenAt: '2026-09-08T12:00:00.000Z' })
        .expect(400);

      const day = await request(app.url)
        .get('/days/2026-09-08')
        .set({ Authorization: `Bearer ${fresh}` });
      expect(day.body.meals).toHaveLength(0);

      // The attempt went back: nothing was noted, nothing was spent.
      const row = await Effect.runPromise(
        Effect.map(db.query.user.findFirst({ where: { email: emailFor('test-meals-nofood') } }), requireRow),
      );
      expect(row.quotaUsed).toBe(0);
    });

    it('moves a meal to the hour it was eaten', async () => {
      const fresh = await freshUser('test-meals-hour');
      const late = await log(fresh, 'chocolat chaud note en retard', '2026-09-08T11:23:00.000Z', breakfast);

      const moved = await request(app.url)
        .patch(`/meals/${late.body.meal.id}`)
        .set({ Authorization: `Bearer ${fresh}` })
        .send({ eatenAt: '2026-09-08T06:15:00.000Z' })
        .expect(200);

      expect(new Date(moved.body.eatenAt).toISOString()).toBe('2026-09-08T06:15:00.000Z');
    });
  });

  it('refuses to resize a line nobody measured', async () => {
    const { userId, auth } = await withCurry('test-meals-unmeasured');
    const meal = await Effect.runPromise(
      Effect.map(db.query.meal.findFirst({ where: { userId }, with: { items: true } }), requireRow),
    );

    await request(app.url)
      .patch(`/meals/${meal.id}/items/does-not-exist`)
      .set(auth())
      .send({ quantity: 30 })
      .expect(404);
  });
});
