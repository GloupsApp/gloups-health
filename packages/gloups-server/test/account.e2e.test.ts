import { insertMealFixture, requireRow } from './fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';

describe('account export and recovery', () => {
  let app: TestApi;
  let db: Database;

  const signIn = async (installationId: string) => {
    const response = await request(app.url).post('/auth/anonymous').send({ installationId }).expect(201);
    return response.body as { accessToken: string; refreshToken: string; userId: string };
  };
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const newCode = async (token: string) =>
    (await request(app.url).post('/me/recovery-code').set(as(token)).expect(201)).body.code as string;
  const recover = (code: string, installationId: string) =>
    request(app.url).post('/auth/recover').send({ code, installationId });

  const addMeal = (userId: string, title: string) =>
    insertMealFixture(
      db,
      {
        userId,
        eatenAt: new Date('2026-10-01T12:30:00.000Z'),
        mealType: 'lunch',
        source: 'text',
        status: 'analyzed',
        title,
        totalKcal: 520,
        proteinG: 30,
        carbG: 60,
        fatG: 15,
      },
      [
        {
          name: 'Riz',
          quantity: 150,
          unit: 'g',
          grams: 150,
          kcal: 200,
          proteinG: 4,
          carbG: 44,
          fatG: 0.5,
          position: 0,
        },
        {
          name: 'Poulet',
          quantity: 120,
          unit: 'g',
          grams: 120,
          kcal: 320,
          proteinG: 26,
          carbG: 16,
          fatG: 14.5,
          position: 1,
        },
      ],
    );

  beforeAll(async () => {
    app = await startTestApi();
    db = app.db;
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.installationId, 'test-account-%')));
    });
  });

  describe('export', () => {
    it('hands over everything kept, as a dated attachment', async () => {
      const alice = await signIn('test-account-export-alice');
      const mallory = await signIn('test-account-export-mallory');
      await Effect.runPromise(
        db.insert(tables.profile).values({
          userId: alice.userId,
          sex: 'female',
          birthYear: 1990,
          heightCm: 165,
          weightKg: 64,
          activityLevel: 'light',
          goal: 'lose',
          rateKgPerWeek: 0.3,
          timeZone: 'Europe/Paris',
        }),
      );
      await addMeal(alice.userId, 'Riz au poulet');
      await addMeal(mallory.userId, 'Pas le sien');
      await Effect.runPromise(
        db
          .insert(tables.weightEntry)
          .values({ userId: alice.userId, measuredAt: new Date('2026-10-02T07:00:00.000Z'), kg: 64.2 }),
      );
      await Effect.runPromise(
        db
          .insert(tables.activityDay)
          .values({ userId: alice.userId, date: new Date('2026-10-02'), activeKcal: 410, steps: 9000 }),
      );
      await Effect.runPromise(
        db.insert(tables.plannedMeal).values({
          userId: alice.userId,
          date: new Date('2026-10-12'),
          mealType: 'dinner',
          title: 'Soupe',
          totalKcal: 350,
        }),
      );
      await Effect.runPromise(
        db
          .insert(tables.favorite)
          .values({ userId: alice.userId, kind: 'food', title: 'Pomme', items: [], totalKcal: 80 }),
      );

      const response = await request(app.url).get('/me/export').set(as(alice.accessToken)).expect(200);

      expect(response.headers['content-type']).toContain('application/json');
      expect(response.headers['content-disposition']).toMatch(
        /^attachment; filename="gloups-export-\d{4}-\d{2}-\d{2}\.json"$/,
      );
      const body = response.body;
      expect(body.profile).toMatchObject({ sex: 'FEMALE', heightCm: 165, goal: 'LOSE' });
      expect(body.kitchen.diet).toBe('omnivore');
      expect(body.meals).toHaveLength(1);
      expect(body.meals[0]).toMatchObject({
        title: 'Riz au poulet',
        mealType: 'LUNCH',
        eatenAt: '2026-10-01T12:30:00.000Z',
      });
      expect(body.meals[0].items.map((item: { name: string }) => item.name)).toEqual(['Riz', 'Poulet']);
      expect(body.meals[0].items[1]).toMatchObject({ quantity: 120, unit: 'g', kcal: 320, proteinG: 26 });
      expect(body.weighIns).toEqual([{ measuredAt: '2026-10-02T07:00:00.000Z', kg: 64.2, source: 'MANUAL' }]);
      expect(body.activityDays).toEqual([{ date: '2026-10-02', activeKcal: 410, steps: 9000, source: 'HEALTH' }]);
      expect(body.plannedMeals[0]).toMatchObject({ date: '2026-10-12', mealType: 'DINNER', title: 'Soupe' });
      expect(body.favorites[0]).toMatchObject({ kind: 'FOOD', title: 'Pomme' });
      expect(JSON.stringify(body)).not.toContain('Pas le sien');
      expect(JSON.stringify(body)).not.toContain(alice.userId);
    });

    it('asks for a session', async () => {
      await request(app.url).get('/me/export').expect(401);
    });
  });

  describe('recovery', () => {
    it('moves the account to a new phone, which gets fresh tokens while the old one loses its own', async () => {
      const oldPhone = await signIn('test-account-old-phone');
      await addMeal(oldPhone.userId, 'Mon repas');
      const code = await newCode(oldPhone.accessToken);
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);

      // The new phone signed in on first launch, as the app does, and noted nothing.
      const fresh = await signIn('test-account-new-phone');
      const recovered = await recover(code.toLowerCase().replace(/-/g, ' '), 'test-account-new-phone').expect(201);

      expect(recovered.body.userId).toBe(oldPhone.userId);
      expect(recovered.body.accessToken).toEqual(expect.any(String));
      expect(
        await Effect.runPromise(
          Effect.map(db.query.user.findFirst({ where: { id: fresh.userId } }), (row) => row ?? null),
        ),
      ).toBeNull();
      const meals = await request(app.url).get('/me/export').set(as(recovered.body.accessToken)).expect(200);
      expect(meals.body.meals[0].title).toBe('Mon repas');

      await request(app.url).post('/auth/refresh').send({ refreshToken: oldPhone.refreshToken }).expect(401);
      await request(app.url).post('/auth/refresh').send({ refreshToken: recovered.body.refreshToken }).expect(201);

      // The old phone signing in again gets an empty account of its own, not this one.
      const again = await signIn('test-account-old-phone');
      expect(again.userId).not.toBe(oldPhone.userId);
    });

    it('spends the code: a second use is refused', async () => {
      const owner = await signIn('test-account-reuse');
      const code = await newCode(owner.accessToken);

      await recover(code, 'test-account-reuse-new-1').expect(201);
      await recover(code, 'test-account-reuse-new-2').expect(401);
    });

    it('refuses a wrong code, a malformed one, and a code replaced by a newer one', async () => {
      const owner = await signIn('test-account-wrong');
      const first = await newCode(owner.accessToken);
      const second = await newCode(owner.accessToken);

      await recover('AAAA-BBBB-CCCC', 'test-account-wrong-new').expect(401);
      await recover('AAAA', 'test-account-wrong-new').expect(400);
      await recover(first, 'test-account-wrong-new').expect(401);
      const stored = await Effect.runPromise(
        Effect.map(db.query.user.findFirst({ where: { id: owner.userId } }), requireRow),
      );
      expect(stored.installationId).toBe('test-account-wrong');

      await recover(second, 'test-account-wrong-new').expect(201);
    });

    it('will not erase a phone that already has meals of its own', async () => {
      const owner = await signIn('test-account-busy-owner');
      const code = await newCode(owner.accessToken);
      const busy = await signIn('test-account-busy-phone');
      await addMeal(busy.userId, 'Déjà noté ici');

      const refused = await recover(code, 'test-account-busy-phone').expect(409);

      expect(refused.body.code).toBe('installation_in_use');
      expect(refused.body.message).toEqual(expect.any(String));
      expect(await Effect.runPromise(db.$count(tables.meal, eq(tables.meal.userId, busy.userId)))).toBe(1);
      // The code was not spent by the refusal.
      await recover(code, 'test-account-busy-elsewhere').expect(201);
    });

    it('only ever recovers the account the code was made for', async () => {
      const alice = await signIn('test-account-iso-alice');
      const bob = await signIn('test-account-iso-bob');
      await newCode(alice.accessToken);
      const bobCode = await newCode(bob.accessToken);

      const recovered = await recover(bobCode, 'test-account-iso-new').expect(201);

      expect(recovered.body.userId).toBe(bob.userId);
      const aliceNow = await Effect.runPromise(
        Effect.map(db.query.user.findFirst({ where: { id: alice.userId } }), requireRow),
      );
      expect(aliceNow.installationId).toBe('test-account-iso-alice');
      expect(aliceNow.recoveryCodeHash).not.toBeNull();
    });

    it('asks for a session to make a code', async () => {
      await request(app.url).post('/me/recovery-code').expect(401);
    });
  });
});
