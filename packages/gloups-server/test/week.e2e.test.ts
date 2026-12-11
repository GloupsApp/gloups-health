import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Array as Arr, DateTime, Effect, pipe, String as Str } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import { dayKey, type PlannedMeal, type WeekMeal } from '@gloups/contracts';
import type { Database } from '../src/db/database';
import { fromJson } from '../src/shared/domain/json';
import { AgentStub } from './agent-stub';
import { signInAs } from './sign-in';

const meal = (slot: number, title: string, totalKcal: number, ingredient: string): WeekMeal => ({
  slot,
  title,
  why: 'Croustillant dehors, fondant dedans.',
  minutes: 20,
  appliances: [],
  totalKcal,
  proteinG: 30,
  carbG: 40,
  fatG: 15,
  fiberG: 6,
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
  let app: TestApi;
  let db: Database['Service'];
  let claude: AgentStub;
  let accessToken: string;
  // Days ahead, so no moment is left behind by the clock while the test runs.
  const later = (days: number) =>
    dayKey(DateTime.nowUnsafe().pipe(DateTime.add({ days }), DateTime.toDateUtc), 'Europe/Paris');

  beforeAll(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        claude = new AgentStub();
        app = yield* Effect.promise(() => startTestApi(claude));
        db = app.db;

        const signIn = yield* Effect.promise(() => signInAs(app.url, 'test-week-1'));
        accessToken = signIn.body.accessToken;
        yield* Effect.promise(() =>
          request(app.url)
            .put('/profile')
            .set({ Authorization: `Bearer ${accessToken}` })
            .send(onboarding)
            .expect(200),
        );
      }),
    ),
  );

  afterAll(() =>
    app?.close(() =>
      Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-week-%')).pipe(Effect.asVoid)),
    ),
  );

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });

  it('plans every slot in one question, sized for its part of the day, with the shopping', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const first = later(1);
        const second = later(2);
        const day = yield* Effect.promise(() => request(app.url).get(`/days/${first}`).set(auth()).expect(200));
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

        const response = yield* Effect.promise(() =>
          request(app.url)
            .post('/week')
            .set(auth())
            .send({
              slots: [
                { date: first, mealType: 'lunch' },
                { date: first, mealType: 'dinner' },
                { date: second, mealType: 'dinner' },
              ],
            })
            .expect(200),
        );

        expect(claude.calls).toBe(calls + 1);
        expect(claude.lastPrompt).toContain(`dîner: ${dinner} calories`);
        const events = pipe(response.text, Str.split('\n\n'), Arr.filter(Str.startsWith('event: meal')));
        const planned = yield* Effect.forEach(
          events,
          (event) =>
            fromJson(Str.split(event, 'data: ')[1]).pipe(Effect.map((data) => (data as { meal: PlannedMeal }).meal)),
          { concurrency: 1 },
        );
        // The recipe travels with the plan: what makes it good, and how to cook it.
        expect(planned[0].description).toBe('Croustillant dehors, fondant dedans.');
        expect(planned[0].steps).toEqual(['Fais dorer 6 min à feu vif.', 'Sers avec la sauce.']);
        expect(Arr.map(planned, (one) => [one.date, one.mealType, one.title])).toEqual([
          [first, 'lunch', 'Poulet, riz, brocolis'],
          [first, 'dinner', 'Saumon, quinoa'],
        ]);

        const list = yield* Effect.promise(() => request(app.url).get('/shopping').set(auth()).expect(200));
        expect(list.body.items.map((item: { name: string }) => item.name).sort()).toEqual([
          'Filets de poulet',
          'Pavés de saumon',
        ]);
      }),
    ));

  it('refuses a week whose days are already full, without spending a question', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const date = later(3);
        yield* Effect.promise(() =>
          request(app.url)
            .post('/planned')
            .set(auth())
            .send({ date, mealType: 'lunch', title: 'Buffet', totalKcal: 5000, minutes: null, ingredients: [] })
            .expect(201),
        );
        const calls = claude.calls;

        yield* Effect.promise(() =>
          request(app.url)
            .post('/week')
            .set(auth())
            .send({ slots: [{ date, mealType: 'dinner' }] })
            .expect(422),
        );
        expect(claude.calls).toBe(calls);
      }),
    ));

  it('starts the week over, taking the lines not yet bought with it', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const from = later(1);
        const to = later(7);
        yield* Effect.promise(() => request(app.url).delete(`/planned?from=${from}&to=${to}`).set(auth()).expect(204));

        const left = yield* Effect.promise(() =>
          request(app.url).get(`/planned?from=${from}&to=${to}`).set(auth()).expect(200),
        );
        expect(left.body.planned).toEqual([]);
        const list = yield* Effect.promise(() => request(app.url).get('/shopping').set(auth()).expect(200));
        expect(list.body.items).toEqual([]);
      }),
    ));

  it('keeps a moment open for the others when it is planned in the same week', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const date = later(4);
        // Said to be skipped, and yet asked for: the dinner must not take its part too.
        yield* Effect.promise(() =>
          request(app.url)
            .post(`/days/${date}/fasted`)
            .set(auth())
            .send({ mealType: 'lunch', fasted: true })
            .expect((response) => expect(response.status).toBeLessThan(300)),
        );
        yield* Effect.promise(() =>
          request(app.url)
            .post('/planned')
            .set(auth())
            .send({
              date: later(5),
              mealType: 'dinner',
              title: 'Tajine de lotte',
              totalKcal: 500,
              minutes: null,
              ingredients: [],
            })
            .expect(201),
        );
        const day = yield* Effect.promise(() => request(app.url).get(`/days/${date}`).set(auth()).expect(200));
        claude.next = { meals: [] } as never;

        yield* Effect.promise(() =>
          request(app.url)
            .post('/week')
            .set(auth())
            .send({
              slots: [
                { date, mealType: 'lunch' },
                { date, mealType: 'dinner' },
              ],
            })
            .expect(200),
        );

        expect(claude.lastPrompt).toContain(`dîner: ${Math.round(day.body.budgetKcal * 0.27)} calories`);
        // What is already planned is not served again; the classics need no direction from elsewhere.
        expect(claude.lastPrompt).toMatch(/à ne pas reproposer: .*Tajine de lotte/);
        expect(claude.lastPrompt).toContain('Elle préfère les classiques');
        expect(claude.lastPrompt).not.toContain('Piste pour cette fois');

        yield* Effect.promise(() =>
          request(app.url)
            .put('/kitchen')
            .set(auth())
            .send({
              equipment: ['oven', 'hob'],
              household: 1,
              diet: 'omnivore',
              allergies: [],
              dislikes: '',
              novelty: true,
            })
            .expect(200),
        );
        yield* Effect.promise(() =>
          request(app.url)
            .post('/week')
            .set(auth())
            .send({ slots: [{ date, mealType: 'dinner' }] })
            .expect(200),
        );
        expect(claude.lastPrompt).toContain('Piste pour cette fois: ');
      }),
    ));
});
