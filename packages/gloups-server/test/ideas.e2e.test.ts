import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import { dayKey, type MealIdea } from '@gloups/contracts';
import type { Database } from '../src/db/database';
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
  const day = dayKey(new Date(Date.now() + 24 * 60 * 60 * 1000), 'Europe/Paris');

  beforeAll(async () => {
    claude = new AgentStub();
    app = await startTestApi(claude);
    db = app.db;
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-ideas-%')));
    });
  });

  type Auth = () => { Authorization: string };

  /** A synthetic person of its own, onboarded with the profile given, so no other plan or moment leaks in. */
  async function onboarded(label: string, profile: Record<string, unknown> = onboarding): Promise<Auth> {
    const { accessToken } = (await signInAs(app.url, `test-ideas-${label}`)).body;
    const auth = () => ({ Authorization: `Bearer ${accessToken}` });
    await request(app.url).put('/profile').set(auth()).send(profile).expect(200);
    return auth;
  }

  const ask = async (auth: Auth, mealType: string) => {
    const response = await request(app.url).post('/ideas').set(auth()).send({ date: day, mealType }).expect(200);
    return response.text
      .split('\n\n')
      .filter((event) => event.startsWith('event: idea'))
      .map((event) => (JSON.parse(event.split('data: ')[1]) as { idea: MealIdea }).idea.title);
  };

  const remaining = async (auth: Auth) => {
    const summary = await request(app.url).get(`/days/${day}`).set(auth()).expect(200);
    return summary.body.remainingKcal - summary.body.plannedKcal;
  };

  const target = () => Number(/dont environ (\d+) pour ce repas/.exec(claude.lastPrompt)?.[1]);

  it('sizes a dinner for its part of the day, leaving room for a dessert', async () => {
    const auth = await onboarded('dinner');
    const left = await remaining(auth);
    const share = Math.round(left * 0.27);
    claude.next = {
      ideas: [idea('Poisson, riz', share), idea('Curry', share + 40), idea('Raclette', Math.round(left * 0.5))],
    } as never;

    const titles = await ask(auth, 'dinner');

    expect(Math.abs(target() - share)).toBeLessThanOrEqual(1);
    expect(titles).toEqual(['Poisson, riz', 'Curry']);
  });

  it('keeps a snack or a dessert to its own part', async () => {
    const auth = await onboarded('snack');
    const left = await remaining(auth);
    claude.next = { ideas: [idea('Yaourt, miel', 150), idea('Crumble', 600)] } as never;

    expect(await ask(auth, 'snack')).toEqual(['Yaourt, miel']);
    expect(Math.abs(target() - left * 0.1)).toBeLessThanOrEqual(1);
  });

  it('gives the meals usually skipped to the ones that are eaten', async () => {
    const auth = await onboarded('skipped', { ...onboarding, skippedMoments: ['breakfast'] });
    const left = await remaining(auth);
    claude.next = { ideas: [idea('Poulet, riz', Math.round((left * 0.28) / 0.8))] } as never;

    expect(await ask(auth, 'lunch')).toEqual(['Poulet, riz']);
    expect(Math.abs(target() - (left * 0.28) / 0.8)).toBeLessThanOrEqual(1);
  });

  it('leaves the last meal of the day what is left, minus the dessert', async () => {
    // Breakfast is usually skipped, and today lunch was gone without too.
    const auth = await onboarded('last', { ...onboarding, skippedMoments: ['breakfast'] });
    await request(app.url)
      .post(`/days/${day}/fasted`)
      .set(auth())
      .send({ mealType: 'lunch', fasted: true })
      .expect((response) => expect(response.status).toBeLessThan(300));
    const left = await remaining(auth);
    const share = (left * 0.27) / 0.52;
    claude.next = { ideas: [idea('Saumon, quinoa', Math.round(share) - 20)] } as never;

    expect(await ask(auth, 'dinner')).toEqual(['Saumon, quinoa']);
    expect(Math.abs(target() - share)).toBeLessThanOrEqual(1);
  });
});
