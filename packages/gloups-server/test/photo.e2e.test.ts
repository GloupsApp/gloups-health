import { requireRow } from './fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { BunServices } from '@effect/platform-bun';
import { Array as Arr, Duration, Effect, FileSystem, Option, Path, pipe, Schema, Stream, String as Str } from 'effect';
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import sharp from 'sharp';
import type { Database } from '../src/db/database';
import { fromJson } from '../src/shared/domain/json';
import { mealSchema, type Estimation, parse } from '@gloups/contracts';
import { AgentStub } from './agent-stub';
import { emailFor, signInAs } from './sign-in';

const ESTIMATION: Estimation = {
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
};

/** A copy of the estimation of its own, so a scenario that changes it leaves the others theirs. */
const estimation = (): Estimation => structuredClone(ESTIMATION);

const mealIdSchema = Schema.Struct({ id: mealSchema.fields.id });

interface SseEvent {
  type: string;
  [key: string]: unknown;
}

const parseSse = (body: string) =>
  Effect.forEach(
    pipe(body, Str.split('\n\n'), Arr.filter(Str.includes('data:'))),
    (block) => {
      const line = pipe(block, Str.split('\n'), Arr.findFirst(Str.startsWith('data:')), Option.getOrThrow);
      return fromJson(pipe(line, Str.slice('data:'.length), Str.trim)).pipe(Effect.map((event) => event as SseEvent));
    },
    { concurrency: 1 },
  );

describe('photo analysis', () => {
  let app: TestApi;
  let db: Database['Service'];
  let claude: AgentStub;

  const image = Buffer.from(Str.repeat('a', 200)).toString('base64');

  beforeAll(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        claude = new AgentStub();
        claude.next = estimation();
        app = yield* Effect.promise(() => startTestApi(claude));
        db = app.db;
      }),
    ),
  );

  afterAll(() =>
    app?.close(() =>
      Effect.runPromise(
        Effect.gen(function* () {
          yield* db.delete(tables.user).where(like(tables.user.email, 'test-photo-%'));
          yield* db.delete(tables.analysisCache);
        }),
      ),
    ),
  );

  /** A synthetic person of its own, so no scenario spends another one's quota or finds its meals. */
  const freshUser = Effect.fnUntraced(function* (label: string) {
    const { accessToken } = (yield* Effect.promise(() => signInAs(app.url, `test-photo-${label}`))).body;
    const send = (payload: Record<string, unknown>) =>
      request(app.url).post('/analysis/photo').set('Authorization', `Bearer ${accessToken}`).send(payload);
    return { accessToken, send };
  });

  it('streams each food before the finished meal', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { send } = yield* freshUser('stream');
        const response = yield* Effect.promise(() => send({ image, eatenAt: '2026-09-10T19:20:00.000Z' }).expect(200));
        const events = yield* parseSse(response.text);

        const items = Arr.filter(events, (event) => event.type === 'item');
        expect(items).toHaveLength(3);
        expect((items[0].item as { name: string }).name).toBe('Riz basmati');
        expect((items[2].item as { name: string }).name).toBe('Sauce curry coco');

        const done = events.at(-1);
        expect(done).toMatchObject({ type: 'done', meal: { totalKcal: 566, kcalLow: 504 } });
      }),
    ));

  it('streams a food matched to Ciqual with the table figures already in it', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        // Its own person, so this analysis spends nobody else's quota.
        const signIn = yield* Effect.promise(() => signInAs(app.url, 'test-photo-ciqual'));
        claude.next = {
          ...estimation(),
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

        const response = yield* Effect.promise(() =>
          request(app.url)
            .post('/analysis/photo')
            .set('Authorization', `Bearer ${signIn.body.accessToken}`)
            // A shot of its own, so no answer cached by another scenario stands in for the model.
            .send({ image: Buffer.from(Str.repeat('h', 200)).toString('base64'), eatenAt: '2026-09-10T12:30:00.000Z' })
            .expect(200),
        );
        claude.next = estimation();
        const events = yield* parseSse(response.text);

        const items = Arr.filter(events, (event) => event.type === 'item');
        expect(items).toHaveLength(1);
        expect(items[0].item).toMatchObject({ ciqualCode: 9104, kcal: 290, carbG: 63.6 });
        expect(events.at(-1)).toMatchObject({ meal: { totalKcal: 290 } });
      }),
    ));

  it('keeps the photo on the meal it produced', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { accessToken, send } = yield* freshUser('kept');
        const response = yield* Effect.promise(() =>
          send({ image: Buffer.from(Str.repeat('b', 200)).toString('base64') }).expect(200),
        );
        const done = (yield* parseSse(response.text)).at(-1);
        const { id: mealId } = parse(mealIdSchema, done?.meal);

        const stored = yield* db.query.meal
          .findFirst({ where: { id: mealId }, with: { photos: true, items: true } })
          .pipe(Effect.map(requireRow));
        expect(stored.photos).toHaveLength(1);
        expect(stored.photos[0].key).toMatch(/\.jpg$/);
        // And every line it read knows which shot it came from.
        expect(Arr.every(stored.items, (item) => item.photoId === stored.photos[0].id)).toBe(true);
        expect(stored.source).toBe('photo');
        expect(done).toMatchObject({ meal: { hasPhoto: true } });

        const photo = yield* Effect.promise(() =>
          request(app.url).get(`/meals/${mealId}/photo`).set('Authorization', `Bearer ${accessToken}`).expect(200),
        );
        expect(photo.headers['content-type']).toContain('image/jpeg');
      }),
    ));

  it('serves a small copy of the photo, made once and dropped with the meal', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { accessToken, send } = yield* freshUser('small');
        yield* Effect.promise(() => send({ image: Buffer.from(Str.repeat('i', 200)).toString('base64') }).expect(200));
        const meal = yield* db.query.meal
          .findFirst({
            where: { source: 'photo', user: { email: emailFor('test-photo-small') } },
            with: { photos: true },
          })
          .pipe(Effect.map(requireRow));
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const original = path.resolve(app.env.GLOUPS_PHOTO_DIR, meal.photos[0].key);
        const besideOriginal = () => fs.readDirectory(path.dirname(original));
        yield* Effect.promise(() =>
          sharp({ create: { width: 1024, height: 768, channels: 3, background: '#c86' } })
            .jpeg()
            .toFile(original),
        );
        const get = (query: string) =>
          request(app.url).get(`/meals/${meal.id}/photo${query}`).set('Authorization', `Bearer ${accessToken}`);

        const small = yield* Effect.promise(() => get('?w=160').expect(200));

        expect(small.headers['content-type']).toContain('image/jpeg');
        expect(small.headers['cache-control']).toContain('immutable');
        expect((yield* Effect.promise(() => sharp(small.body as Buffer).metadata())).width).toBe(160);
        const made = yield* besideOriginal();
        expect(made).toContain(`${path.basename(original)}.w160.jpg`);
        yield* Effect.promise(() => get('?w=161').expect(400));

        yield* Effect.promise(() =>
          request(app.url).delete(`/meals/${meal.id}`).set('Authorization', `Bearer ${accessToken}`).expect(204),
        );
        const left = yield* besideOriginal();
        expect(Arr.filter(left, Str.startsWith(path.basename(original)))).toEqual([]);
      }).pipe(Effect.provide(BunServices.layer)),
    ));

  it('replays an identical photo from the cache without calling the model', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { send } = yield* freshUser('cached');
        // The first send of the photo is what fills the cache.
        yield* Effect.promise(() => send({ image }).expect(200));
        const before = claude.calls;
        const response = yield* Effect.promise(() => send({ image }).expect(200));
        const events = yield* parseSse(response.text);

        expect(claude.calls).toBe(before);
        expect(Arr.filter(events, (event) => event.type === 'item')).toHaveLength(3);
        expect(events.at(-1)?.cached).toBe(true);
      }),
    ));

  it('reports a model failure as an error event and gives the quota back', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const signIn = yield* Effect.promise(() => signInAs(app.url, 'test-photo-2'));

        claude.failNext = true;
        const failed = yield* Effect.promise(() =>
          request(app.url)
            .post('/analysis/photo')
            .set('Authorization', `Bearer ${signIn.body.accessToken}`)
            .send({ image: Buffer.from(Str.repeat('c', 200)).toString('base64') })
            .expect(200),
        );

        expect((yield* parseSse(failed.text)).at(-1)).toEqual({ type: 'error', code: 'analysis_failed' });

        const ok = yield* Effect.promise(() =>
          request(app.url)
            .post('/analysis/photo')
            .set('Authorization', `Bearer ${signIn.body.accessToken}`)
            .send({ image: Buffer.from(Str.repeat('d', 200)).toString('base64') })
            .expect(200),
        );

        const done = (yield* parseSse(ok.text)).at(-1);
        expect(done).toMatchObject({ quota: { remaining: 2 } });
      }),
    ));

  it('accepts a photo of a realistic size', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        // A plate compressed to 1024px lands around 350kb, well past what express
        // allows by default. Its own user, so it does not spend the shared quota.
        const signIn = yield* Effect.promise(() => signInAs(app.url, 'test-photo-big'));

        const realistic = Buffer.alloc(350_000, 7).toString('base64');
        const response = yield* Effect.promise(() =>
          request(app.url)
            .post('/analysis/photo')
            .set('Authorization', `Bearer ${signIn.body.accessToken}`)
            .send({ image: realistic })
            .expect(200),
        );

        expect((yield* parseSse(response.text)).at(-1)?.type).toBe('done');
      }),
    ));

  it('refuses an image that is not base64 content', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { send } = yield* freshUser('not-base64');
        yield* Effect.promise(() => send({ image: 'nope' }).expect(400));
      }),
    ));

  it('hands back the meal a send already made rather than analysing it twice', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const signIn = yield* Effect.promise(() => signInAs(app.url, 'test-photo-again'));
        const token = signIn.body.accessToken;
        const shot = Buffer.from(Str.repeat('f', 200)).toString('base64');

        const first = yield* Effect.promise(() =>
          request(app.url)
            .post('/analysis/photo')
            .set('Authorization', `Bearer ${token}`)
            .send({ requestId: 'send-sent-twice', image: shot })
            .expect(200),
        );
        const { id: made } = parse(mealIdSchema, (yield* parseSse(first.text)).at(-1)?.meal);

        // The estimation cache is written when the answer lands, so replays that
        // left before it did find nothing there: the name of the send is all that
        // stands between one lost answer and a second full analysis.
        yield* db.delete(tables.analysisCache);

        const calls = claude.calls;
        const again = yield* Effect.promise(() =>
          request(app.url)
            .post('/analysis/photo-blocking')
            .set('Authorization', `Bearer ${token}`)
            .send({ requestId: 'send-sent-twice', image: shot })
            .expect(201),
        );

        expect(claude.calls).toBe(calls);
        expect(again.body.meal.id).toBe(made);
        const meals = yield* db.$count(tables.meal, eq(tables.meal.requestId, 'send-sent-twice'));
        expect(meals).toBe(1);
      }),
    ));

  it('answers the replay path in one piece, without streaming', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const signIn = yield* Effect.promise(() => signInAs(app.url, 'test-photo-replay'));

        const response = yield* Effect.promise(() =>
          request(app.url)
            .post('/analysis/photo-blocking')
            .set('Authorization', `Bearer ${signIn.body.accessToken}`)
            .send({ image: Buffer.from(Str.repeat('e', 200)).toString('base64') })
            .expect(201),
        );

        expect(response.body.meal.totalKcal).toBe(566);
        expect(response.text).not.toContain('event:');
      }),
    ));

  it(
    'finishes saving an admitted photo after the client disconnects',
    () =>
      Effect.runPromise(
        Effect.gen(function* () {
          const signIn = yield* Effect.promise(() => signInAs(app.url, 'test-photo-disconnect'));
          const authorization = `Bearer ${signIn.body.accessToken}`;
          const requestId = 'send-disconnected';
          const shot = Buffer.from(Str.repeat('g', 200)).toString('base64');
          const payload = { requestId, image: shot };
          const storedMeal = () => db.query.meal.findFirst({ where: { requestId } });
          claude.streamDelayMs = 20;

          yield* Effect.gen(function* () {
            // The request lives in this scope: closing it hangs up, as a client that goes away does.
            const frame = yield* Effect.scoped(
              Effect.gen(function* () {
                const client = (yield* HttpClient.HttpClient).pipe(HttpClient.withScope);
                const response = yield* client.execute(
                  HttpClientRequest.post(`${app.url}/analysis/photo`).pipe(
                    HttpClientRequest.setHeader('authorization', authorization),
                    HttpClientRequest.bodyJsonUnsafe(payload),
                  ),
                );
                expect(response.status).toBe(200);
                return yield* response.stream.pipe(Stream.runHead);
              }),
            ).pipe(Effect.timeout(Duration.seconds(3)), Effect.provide(FetchHttpClient.layer));
            if (Option.isNone(frame)) throw new Error('Expected a streaming response');
            expect(new TextDecoder().decode(frame.value)).toContain('event: item');
            const rightAfter = yield* storedMeal();
            expect(rightAfter).toBeUndefined();

            let saved = yield* storedMeal();
            for (let attempt = 0; saved === undefined && attempt < 60; attempt += 1) {
              yield* Effect.sleep(Duration.millis(50));
              saved = yield* storedMeal();
            }
            const { id } = requireRow(saved);
            const calls = claude.calls;
            const replay = yield* Effect.promise(() =>
              request(app.url)
                .post('/analysis/photo-blocking')
                .set('Authorization', authorization)
                .send(payload)
                .expect(201),
            );

            expect(replay.body.meal.id).toBe(id);
            expect(claude.calls).toBe(calls);
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                claude.streamDelayMs = 0;
              }),
            ),
          );
        }),
      ),
    8_000,
  );
});
