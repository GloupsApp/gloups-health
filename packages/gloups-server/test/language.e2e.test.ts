import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { Effect } from 'effect';
import { like } from 'drizzle-orm';
import type { Estimation } from '@gloups/contracts';
import * as tables from '../src/db/schema';
import type { Database } from '../src/db/database';
import { AgentStub } from './agent-stub';
import { request } from './http';
import { signInAs } from './sign-in';
import { startTestApi, type TestApi } from './test-api';

const estimation: Estimation = {
  title: 'Scrambled eggs',
  mealType: 'breakfast',
  items: [
    {
      name: 'Eggs',
      quantity: 2,
      unit: 'pièce',
      grams: 110,
      ciqualCode: null,
      hidden: false,
      kcal: 160,
      proteinG: 14,
      carbG: 1,
      fatG: 11,
      fiberG: 0,
      alcoholG: 0,
      alternatives: [],
      confidence: 0.8,
    },
  ],
  uncertainty: 0.1,
  notFood: false,
  scale: '',
};

describe('the language of an answer', () => {
  let app: TestApi;
  let db: Database['Service'];
  let claude: AgentStub;
  let accessToken: string;

  beforeAll(async () => {
    claude = new AgentStub();
    claude.next = estimation;
    app = await startTestApi(claude, { GLOUPS_FREE_ANALYSES_PER_DAY: '20', GLOUPS_FREE_COACH_PER_WEEK: '20' });
    db = app.db;
    accessToken = (await signInAs(app.url, 'test-language-1')).body.accessToken;
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-language-%')));
      await Effect.runPromise(db.delete(tables.analysisCache));
    });
  });

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });

  /** Each sentence is new, so no cached answer stands in for the model. */
  const analyse = async (text: string, headers: Record<string, string> = {}) => {
    await request(app.url)
      .post('/analysis/text')
      .set({ ...auth(), ...headers })
      .send({ text, eatenAt: '2026-09-10T07:20:00.000Z' })
      .expect(201);
    return claude.languages.at(-1);
  };

  it('reaches the model in the language the app asks for', async () => {
    expect(await analyse('two scrambled eggs', { 'accept-language': 'en' })).toBe('en');
    expect(await analyse('deux œufs brouillés', { 'accept-language': 'fr' })).toBe('fr');
    expect(await analyse('trois œufs brouillés', { 'accept-language': 'fr-CA, en;q=0.5' })).toBe('fr');
  });

  it('speaks English to a request that names no language', async () => {
    expect(await analyse('four scrambled eggs')).toBe('en');
    expect(await analyse('five scrambled eggs', { 'accept-language': 'de-DE' })).toBe('en');
  });

  it('carries the language into the coach and the meals it notes', async () => {
    claude.toolCalls = [{ name: 'log_meal', input: { description: 'six scrambled eggs' } }];
    claude.reply = 'Logged.';
    const before = claude.languages.length;
    await request(app.url)
      .post('/coach/messages')
      .set({ ...auth(), 'accept-language': 'en' })
      .send({ text: 'I had six scrambled eggs' })
      .expect(200);

    // The conversation, then the analysis its tool ran.
    expect(claude.languages.slice(before)).toEqual(['en', 'en']);
  });

  it('writes its own words in the language asked for', async () => {
    claude.toolCalls = [];
    claude.reply = '';
    const turn = await request(app.url).post('/coach/messages').set(auth()).send({ text: 'endless loop?' }).expect(200);

    expect(turn.text).toContain('Could you rephrase?');
  });
});
