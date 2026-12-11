import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Array as Arr, DateTime, Effect, pipe, String as Str } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import { dayKey, type MealIdea } from '@gloups/contracts';
import type { Database } from '../src/db/database';
import { fromJson } from '../src/shared/domain/json';
import { AgentStub } from './agent-stub';
import { signInAs } from './sign-in';

const idea = (title: string, totalKcal: number): MealIdea => ({
  title,
  why: 'De quoi tenir.',
  minutes: 10,
  appliances: [],
  totalKcal,
  proteinG: 30,
  carbG: 40,
  fatG: 15,
  fiberG: 5,
  ingredients: [{ name: 'Oeufs', quantity: '2', alternative: null }],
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
  let app: TestApi;
  let db: Database['Service'];
  let claude: AgentStub;
  // Tomorrow, so no moment is left behind by the clock while the test runs.
  const day = dayKey(DateTime.nowUnsafe().pipe(DateTime.add({ days: 1 }), DateTime.toDateUtc), 'Europe/Paris');

  beforeAll(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        claude = new AgentStub();
        app = yield* Effect.promise(() => startTestApi(claude));
        db = app.db;
      }),
    ),
  );

  afterAll(() =>
    app?.close(() =>
      Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-ideas-%')).pipe(Effect.asVoid)),
    ),
  );

  type Auth = () => { Authorization: string };

  /** A synthetic person of its own, onboarded with the profile given, so no other plan or moment leaks in. */
  const onboarded = Effect.fnUntraced(function* (label: string, profile: Record<string, unknown> = onboarding) {
    const signIn = yield* Effect.promise(() => signInAs(app.url, `test-ideas-${label}`));
    const { accessToken } = signIn.body;
    const auth = () => ({ Authorization: `Bearer ${accessToken}` });
    yield* Effect.promise(() => request(app.url).put('/profile').set(auth()).send(profile).expect(200));
    return auth;
  });

  const ask = Effect.fnUntraced(function* (auth: Auth, mealType: string) {
    const response = yield* Effect.promise(() =>
      request(app.url).post('/ideas').set(auth()).send({ date: day, mealType }).expect(200),
    );
    const events = pipe(response.text, Str.split('\n\n'), Arr.filter(Str.startsWith('event: idea')));
    return yield* Effect.forEach(
      events,
      (event) =>
        fromJson(Str.split(event, 'data: ')[1]).pipe(Effect.map((data) => (data as { idea: MealIdea }).idea.title)),
      { concurrency: 1 },
    );
  });

  const remaining = Effect.fnUntraced(function* (auth: Auth) {
    const summary = yield* Effect.promise(() => request(app.url).get(`/days/${day}`).set(auth()).expect(200));
    return summary.body.remainingKcal - summary.body.plannedKcal;
  });

  const target = () => Number(/dont environ (\d+) pour ce repas/.exec(claude.lastPrompt)?.[1]);

  it('sizes a dinner for its part of the day, leaving room for a dessert', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const auth = yield* onboarded('dinner');
        const left = yield* remaining(auth);
        const share = Math.round(left * 0.27);
        claude.next = {
          ideas: [idea('Poisson, riz', share), idea('Curry', share + 40), idea('Raclette', Math.round(left * 0.5))],
        } as never;

        const titles = yield* ask(auth, 'dinner');

        expect(Math.abs(target() - share)).toBeLessThanOrEqual(1);
        expect(titles).toEqual(['Poisson, riz', 'Curry']);
      }),
    ));

  it('keeps a snack or a dessert to its own part', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const auth = yield* onboarded('snack');
        const left = yield* remaining(auth);
        claude.next = { ideas: [idea('Yaourt, miel', 150), idea('Crumble', 600)] } as never;

        const ideas = yield* ask(auth, 'snack');
        expect(ideas).toEqual(['Yaourt, miel']);
        expect(Math.abs(target() - left * 0.1)).toBeLessThanOrEqual(1);
      }),
    ));

  it('gives the meals usually skipped to the ones that are eaten', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const auth = yield* onboarded('skipped', { ...onboarding, skippedMoments: ['breakfast'] });
        const left = yield* remaining(auth);
        claude.next = { ideas: [idea('Poulet, riz', Math.round((left * 0.28) / 0.8))] } as never;

        const ideas = yield* ask(auth, 'lunch');
        expect(ideas).toEqual(['Poulet, riz']);
        expect(Math.abs(target() - (left * 0.28) / 0.8)).toBeLessThanOrEqual(1);
      }),
    ));

  it('leaves the last meal of the day what is left, minus the dessert', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        // Breakfast is usually skipped, and today lunch was gone without too.
        const auth = yield* onboarded('last', { ...onboarding, skippedMoments: ['breakfast'] });
        yield* Effect.promise(() =>
          request(app.url)
            .post(`/days/${day}/fasted`)
            .set(auth())
            .send({ mealType: 'lunch', fasted: true })
            .expect((response) => expect(response.status).toBeLessThan(300)),
        );
        const left = yield* remaining(auth);
        const share = (left * 0.27) / 0.52;
        claude.next = { ideas: [idea('Saumon, quinoa', Math.round(share) - 20)] } as never;

        const ideas = yield* ask(auth, 'dinner');
        expect(ideas).toEqual(['Saumon, quinoa']);
        expect(Math.abs(target() - share)).toBeLessThanOrEqual(1);
      }),
    ));
});
