import { requireRow } from './fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect, Schema } from 'effect';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import { readdir } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import sharp from 'sharp';
import type { Database } from '../src/db/database';
import { mealSchema, type Estimation, parse } from '@gloups/contracts';
import { AgentStub } from './agent-stub';
import { emailFor, signInAs } from './sign-in';

const ESTIMATION_JSON = JSON.stringify({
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
      name: 'Poulet grillé',
      quantity: 120,
      unit: 'g',
      grams: 120,
      ciqualCode: null,
      hidden: false,
      kcal: 198,
      proteinG: 36,
      carbG: 0,
      fatG: 4.5,
      fiberG: 1.2,
      alcoholG: 0,
      alternatives: [],
      confidence: 0.8,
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
  scale: 'assiette de 26 cm',
});

const mealIdSchema = Schema.Struct({ id: mealSchema.fields.id });

interface SseEvent {
  type: string;
  [key: string]: unknown;
}

function parseSse(body: string): SseEvent[] {
  return body
    .split('\n\n')
    .filter((block) => block.includes('data:'))
    .map((block) => {
      const line = block.split('\n').find((candidate) => candidate.startsWith('data:'));
      return JSON.parse(line!.slice('data:'.length).trim()) as SseEvent;
    });
}

describe('photo analysis', () => {
  let app: TestApi;
  let db: Database['Service'];
  let claude: AgentStub;

  const image = Buffer.from('a'.repeat(200)).toString('base64');

  beforeAll(async () => {
    claude = new AgentStub();
    claude.next = JSON.parse(ESTIMATION_JSON) as Estimation;
    app = await startTestApi(claude);
    db = app.db;
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-photo-%')));
      await Effect.runPromise(db.delete(tables.analysisCache));
    });
  });

  /** A synthetic person of its own, so no scenario spends another one's quota or finds its meals. */
  const freshUser = async (label: string) => {
    const { accessToken } = (await signInAs(app.url, `test-photo-${label}`)).body;
    const send = (payload: Record<string, unknown>) =>
      request(app.url).post('/analysis/photo').set('Authorization', `Bearer ${accessToken}`).send(payload);
    return { accessToken, send };
  };

  it('streams each food before the finished meal', async () => {
    const { send } = await freshUser('stream');
    const response = await send({ image, eatenAt: '2026-09-10T19:20:00.000Z' }).expect(200);
    const events = parseSse(response.text);

    const items = events.filter((event) => event.type === 'item');
    expect(items).toHaveLength(3);
    expect((items[0].item as { name: string }).name).toBe('Riz basmati');
    expect((items[2].item as { name: string }).name).toBe('Sauce curry coco');

    const done = events.at(-1);
    expect(done).toMatchObject({ type: 'done', meal: { totalKcal: 566, kcalLow: 504 } });
  });

  it('streams a food matched to Ciqual with the table figures already in it', async () => {
    // Its own person, so this analysis spends nobody else's quota.
    const signIn = await signInAs(app.url, 'test-photo-ciqual');
    claude.next = {
      ...(JSON.parse(ESTIMATION_JSON) as Estimation),
      items: [
        {
          name: 'Riz blanc',
          quantity: 200,
          unit: 'g',
          grams: 200,
          ciqualCode: 9104,
          hidden: false,
          kcal: null,
          proteinG: null,
          carbG: null,
          fatG: null,
          fiberG: null,
          alcoholG: null,
          alternatives: [],
          confidence: 0.9,
        },
      ],
    } as unknown as Estimation;

    const response = await request(app.url)
      .post('/analysis/photo')
      .set('Authorization', `Bearer ${signIn.body.accessToken}`)
      // A shot of its own, so no answer cached by another scenario stands in for the model.
      .send({ image: Buffer.from('h'.repeat(200)).toString('base64'), eatenAt: '2026-09-10T12:30:00.000Z' })
      .expect(200);
    claude.next = JSON.parse(ESTIMATION_JSON) as Estimation;
    const events = parseSse(response.text);

    const items = events.filter((event) => event.type === 'item');
    expect(items).toHaveLength(1);
    expect(items[0].item).toMatchObject({ ciqualCode: 9104, kcal: 290, carbG: 63.6 });
    expect(events.at(-1)).toMatchObject({ meal: { totalKcal: 290 } });
  });

  it('keeps the photo on the meal it produced', async () => {
    const { accessToken, send } = await freshUser('kept');
    const response = await send({ image: Buffer.from('b'.repeat(200)).toString('base64') }).expect(200);
    const done = parseSse(response.text).at(-1);
    const { id: mealId } = parse(mealIdSchema, done?.meal);

    const stored = await Effect.runPromise(
      Effect.map(db.query.meal.findFirst({ where: { id: mealId }, with: { photos: true, items: true } }), requireRow),
    );
    expect(stored.photos).toHaveLength(1);
    expect(stored.photos[0].key).toMatch(/\.jpg$/);
    // And every line it read knows which shot it came from.
    expect(stored.items.every((item) => item.photoId === stored.photos[0].id)).toBe(true);
    expect(stored.source).toBe('photo');
    expect(done).toMatchObject({ meal: { hasPhoto: true } });

    const photo = await request(app.url)
      .get(`/meals/${mealId}/photo`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(photo.headers['content-type']).toContain('image/jpeg');
  });

  it('serves a small copy of the photo, made once and dropped with the meal', async () => {
    const { accessToken, send } = await freshUser('small');
    await send({ image: Buffer.from('i'.repeat(200)).toString('base64') }).expect(200);
    const meal = await Effect.runPromise(
      Effect.map(
        db.query.meal.findFirst({
          where: { source: 'photo', user: { email: emailFor('test-photo-small') } },
          with: { photos: true },
        }),
        requireRow,
      ),
    );
    const original = resolve(app.env.GLOUPS_PHOTO_DIR, meal.photos[0].key);
    await sharp({ create: { width: 1024, height: 768, channels: 3, background: '#c86' } })
      .jpeg()
      .toFile(original);
    const get = (query: string) =>
      request(app.url).get(`/meals/${meal.id}/photo${query}`).set('Authorization', `Bearer ${accessToken}`);

    const small = await get('?w=160').expect(200);

    expect(small.headers['content-type']).toContain('image/jpeg');
    expect(small.headers['cache-control']).toContain('immutable');
    expect((await sharp(small.body as Buffer).metadata()).width).toBe(160);
    expect(await readdir(dirname(original))).toContain(`${basename(original)}.w160.jpg`);
    await get('?w=161').expect(400);

    await request(app.url).delete(`/meals/${meal.id}`).set('Authorization', `Bearer ${accessToken}`).expect(204);
    expect((await readdir(dirname(original))).filter((file) => file.startsWith(basename(original)))).toEqual([]);
  });

  it('replays an identical photo from the cache without calling the model', async () => {
    const { send } = await freshUser('cached');
    // The first send of the photo is what fills the cache.
    await send({ image }).expect(200);
    const before = claude.calls;
    const response = await send({ image }).expect(200);
    const events = parseSse(response.text);

    expect(claude.calls).toBe(before);
    expect(events.filter((event) => event.type === 'item')).toHaveLength(3);
    expect(events.at(-1)?.cached).toBe(true);
  });

  it('reports a model failure as an error event and gives the quota back', async () => {
    const signIn = await signInAs(app.url, 'test-photo-2');

    claude.failNext = true;
    const failed = await request(app.url)
      .post('/analysis/photo')
      .set('Authorization', `Bearer ${signIn.body.accessToken}`)
      .send({ image: Buffer.from('c'.repeat(200)).toString('base64') })
      .expect(200);

    expect(parseSse(failed.text).at(-1)).toEqual({ type: 'error', code: 'analysis_failed' });

    const ok = await request(app.url)
      .post('/analysis/photo')
      .set('Authorization', `Bearer ${signIn.body.accessToken}`)
      .send({ image: Buffer.from('d'.repeat(200)).toString('base64') })
      .expect(200);

    const done = parseSse(ok.text).at(-1);
    expect(done).toMatchObject({ quota: { remaining: 2 } });
  });

  it('accepts a photo of a realistic size', async () => {
    // A plate compressed to 1024px lands around 350kb, well past what express
    // allows by default. Its own user, so it does not spend the shared quota.
    const signIn = await signInAs(app.url, 'test-photo-big');

    const realistic = Buffer.alloc(350_000, 7).toString('base64');
    const response = await request(app.url)
      .post('/analysis/photo')
      .set('Authorization', `Bearer ${signIn.body.accessToken}`)
      .send({ image: realistic })
      .expect(200);

    expect(parseSse(response.text).at(-1)?.type).toBe('done');
  });

  it('refuses an image that is not base64 content', async () => {
    const { send } = await freshUser('not-base64');
    await send({ image: 'nope' }).expect(400);
  });

  it('hands back the meal a send already made rather than analysing it twice', async () => {
    const signIn = await signInAs(app.url, 'test-photo-again');
    const token = signIn.body.accessToken;
    const shot = Buffer.from('f'.repeat(200)).toString('base64');

    const first = await request(app.url)
      .post('/analysis/photo')
      .set('Authorization', `Bearer ${token}`)
      .send({ requestId: 'send-sent-twice', image: shot })
      .expect(200);
    const { id: made } = parse(mealIdSchema, parseSse(first.text).at(-1)?.meal);

    // The estimation cache is written when the answer lands, so replays that
    // left before it did find nothing there: the name of the send is all that
    // stands between one lost answer and a second full analysis.
    await Effect.runPromise(db.delete(tables.analysisCache));

    const calls = claude.calls;
    const again = await request(app.url)
      .post('/analysis/photo-blocking')
      .set('Authorization', `Bearer ${token}`)
      .send({ requestId: 'send-sent-twice', image: shot })
      .expect(201);

    expect(claude.calls).toBe(calls);
    expect(again.body.meal.id).toBe(made);
    expect(await Effect.runPromise(db.$count(tables.meal, eq(tables.meal.requestId, 'send-sent-twice')))).toBe(1);
  });

  it('answers the replay path in one piece, without streaming', async () => {
    const signIn = await signInAs(app.url, 'test-photo-replay');

    const response = await request(app.url)
      .post('/analysis/photo-blocking')
      .set('Authorization', `Bearer ${signIn.body.accessToken}`)
      .send({ image: Buffer.from('e'.repeat(200)).toString('base64') })
      .expect(201);

    expect(response.body.meal.totalKcal).toBe(566);
    expect(response.text).not.toContain('event:');
  });

  it('finishes saving an admitted photo after the client disconnects', async () => {
    const signIn = await signInAs(app.url, 'test-photo-disconnect');
    const authorization = `Bearer ${signIn.body.accessToken}`;
    const requestId = 'send-disconnected';
    const shot = Buffer.from('g'.repeat(200)).toString('base64');
    const payload = { requestId, image: shot };
    const storedMeal = () => Effect.runPromise(db.query.meal.findFirst({ where: { requestId } }));
    const controller = new AbortController();
    claude.streamDelayMs = 20;

    try {
      const response = await fetch(`${app.url}/analysis/photo`, {
        method: 'POST',
        headers: { authorization, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3_000)]),
      });
      expect(response.status).toBe(200);
      const reader = response.body?.getReader();
      if (reader === undefined) throw new Error('Expected a streaming response');
      const frame = await reader.read();
      expect(new TextDecoder().decode(frame.value)).toContain('event: item');
      controller.abort();
      expect(await storedMeal()).toBeUndefined();

      let saved = await storedMeal();
      for (let attempt = 0; saved === undefined && attempt < 60; attempt += 1) {
        await Bun.sleep(50);
        saved = await storedMeal();
      }
      const { id } = requireRow(saved);
      const calls = claude.calls;
      const replay = await request(app.url)
        .post('/analysis/photo-blocking')
        .set('Authorization', authorization)
        .send(payload)
        .expect(201);

      expect(replay.body.meal.id).toBe(id);
      expect(claude.calls).toBe(calls);
    } finally {
      controller.abort();
      claude.streamDelayMs = 0;
    }
  }, 8_000);
});
