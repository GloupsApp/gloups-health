import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { BunServices } from '@effect/platform-bun';
import { Effect, FileSystem, Layer, Path } from 'effect';
import { SecureRandom } from 'effect/crypto';
import { FetchHttpClient, HttpClient, HttpClientRequest, type HttpClientResponse, type HttpMethod } from 'effect/http';
import { gzipSync } from 'node:zlib';
import { toJson } from '../src/shared/domain/json';
import { signInAs } from './sign-in';
import { startTestApi, type TestApi } from './test-api';

/** The routes no other scenario reaches, each answered as the app expects. */
describe('routes on the edge of the journal', () => {
  let api: TestApi;
  let token: string;
  const sqlite = gzipSync('plain sqlite');
  const delta = gzipSync('{"changed":[]}');

  // The bytes as they travel: what is gzipped stays gzipped.
  const raw = (init: RequestInit) =>
    Effect.provide([FetchHttpClient.layer, Layer.succeed(FetchHttpClient.RequestInit, init)]);

  const send = (path: string, method: HttpMethod.HttpMethod = 'GET', body?: unknown, as = token) => {
    const request = HttpClientRequest.make(method)(`${api.url}${path}`).pipe(
      HttpClientRequest.setHeader('authorization', `Bearer ${as}`),
    );
    return HttpClient.execute(body === undefined ? request : HttpClientRequest.bodyJsonUnsafe(request, body)).pipe(
      raw({ decompress: false } as RequestInit),
    );
  };

  /** A header as fetch reads it: null when the answer leaves it out. */
  const header = (response: HttpClientResponse.HttpClientResponse, name: string) => response.headers[name] ?? null;

  /** Writes a file of the catalogue directory. */
  const catalogFile = Effect.fnUntraced(function* (name: string, data: Uint8Array | string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = api.env.GLOUPS_CATALOG_DIR;
    yield* fs.makeDirectory(directory, { recursive: true });
    const file = path.join(directory, name);
    yield* typeof data === 'string' ? fs.writeFileString(file, data) : fs.writeFile(file, data);
  }, Effect.provide(BunServices.layer));

  const line = (name: string) => ({
    name,
    quantity: 100,
    unit: 'g',
    kcal: 130,
    proteinG: 3,
    carbG: 28,
    fatG: 1,
  });

  const noted = Effect.fnUntraced(function* () {
    const created = yield* send('/meals', 'POST', { items: [line('Riz'), line('Pomme')] });
    const body = yield* created.json;
    return (body as { meal: { id: string; items: { id: string }[] } }).meal;
  });

  beforeAll(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        api = yield* Effect.promise(() => startTestApi());
        yield* catalogFile('catalog-fr.sqlite.gz', sqlite);
        yield* catalogFile('catalog-fr.delta.json.gz', delta);
        const manifest = yield* toJson({
          version: '2026-11-05',
          products: 2,
          bytes: sqlite.length,
          plainBytes: 12,
          country: 'fr',
          delta: { from: '2026-11-04', bytes: delta.length },
        });
        yield* catalogFile('catalog-fr.json', manifest);
        const signIn = yield* Effect.promise(() => signInAs(api.url, SecureRandom.uuidV4Unsafe()));
        token = signIn.body.accessToken;
      }),
    ),
  );

  afterAll(() => api.close());

  it('reads the offline manifest whole', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/catalog/offline/manifest');
        expect(response.status).toBe(200);
        const responseBody = yield* response.json;
        expect(responseBody).toEqual({
          version: '2026-11-05',
          products: 2,
          bytes: sqlite.length,
          plainBytes: 12,
          country: 'fr',
          delta: { from: '2026-11-04', bytes: delta.length },
        });
      }),
    ));

  it('sends the offline catalogue gzipped, with its length', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/catalog/offline/catalog.sqlite');
        expect(response.status).toBe(200);
        expect(header(response, 'content-type')).toBe('application/vnd.sqlite3');
        expect(header(response, 'content-encoding')).toBe('gzip');
        expect(header(response, 'content-length')).toBe(String(sqlite.length));
        expect(header(response, 'cache-control')).toBe('private, max-age=3600');
        expect(header(response, 'content-disposition')).toBe('inline');
        expect(header(response, 'etag')).toMatch(/^"[\da-f]+-[\da-f]+"$/);
        expect(header(response, 'last-modified')).not.toBeNull();
        const responseBytes = yield* response.arrayBuffer;
        expect(new Uint8Array(responseBytes)).toEqual(new Uint8Array(sqlite));
      }),
    ));

  it('sends the delta gzipped, with its length', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/catalog/offline/delta.json');
        expect(response.status).toBe(200);
        expect(header(response, 'content-type')).toBe('application/json');
        expect(header(response, 'content-encoding')).toBe('gzip');
        expect(header(response, 'content-length')).toBe(String(delta.length));
        expect(header(response, 'content-disposition')).toBeNull();
      }),
    ));

  it('answers France when asked for it by name, as when no country is named', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/catalog/offline/manifest?country=fr');
        expect(response.status).toBe(200);
        expect(((yield* response.json) as { country: string }).country).toBe('fr');
      }),
    ));

  it('refuses a country no catalogue is built for', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        for (const path of ['manifest', 'catalog.sqlite', 'delta.json']) {
          const response = yield* send(`/catalog/offline/${path}?country=de`);
          expect(response.status).toBe(400);
          expect(((yield* response.json) as { message: string }).message).toBe('unknown_country');
        }
      }),
    ));

  it('serves the United States from its own files once they are built', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const missing = yield* send('/catalog/offline/manifest?country=us');
        expect(missing.status).toBe(404);
        expect(((yield* missing.json) as { message: string }).message).toBe('catalog_not_built');

        const american = gzipSync('american sqlite');
        yield* catalogFile('catalog-us.sqlite.gz', american);
        const manifestText = yield* toJson({
          version: '2026-11-06',
          products: 1,
          bytes: american.length,
          country: 'us',
          delta: null,
        });
        yield* catalogFile('catalog-us.json', manifestText);

        const manifest = yield* send('/catalog/offline/manifest?country=us');
        const manifestBody = yield* manifest.json;
        expect(manifestBody).toEqual({
          version: '2026-11-06',
          products: 1,
          bytes: american.length,
          country: 'us',
          delta: null,
        });
        const file = yield* send('/catalog/offline/catalog.sqlite?country=us');
        const fileBytes = yield* file.arrayBuffer;
        expect(new Uint8Array(fileBytes)).toEqual(new Uint8Array(american));
        // France is untouched by the other country's build.
        const french = yield* send('/catalog/offline/catalog.sqlite');
        const frenchBytes = yield* french.arrayBuffer;
        expect(new Uint8Array(frenchBytes)).toEqual(new Uint8Array(sqlite));
        const delta = yield* send('/catalog/offline/delta.json?country=us');
        expect(delta.status).toBe(404);
        expect(((yield* delta.json) as { message: string }).message).toBe('delta_not_built');
      }),
    ));

  it('sends the privacy page to the website', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* HttpClient.get(`${api.url}/privacy`).pipe(raw({ redirect: 'manual' }));
        expect(response.status).toBe(302);
        expect(header(response, 'location')).toBe('https://gloups.app/privacy');
      }),
    ));

  it('splits a meal in two', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const meal = yield* noted();
        const response = yield* send(`/meals/${meal.id}/split`, 'POST', { itemIds: [meal.items[0].id] });
        expect(response.status).toBe(201);
        const { left, taken } = (yield* response.json) as Record<string, { id: string; items: unknown[] }>;
        expect(left.items).toHaveLength(1);
        expect(taken.items).toHaveLength(1);
        expect(left.id).not.toBe(taken.id);
      }),
    ));

  it('counts a favourite as used', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const meal = yield* noted();
        const pinned = yield* send('/favorites', 'POST', { mealId: meal.id });
        const { id } = (yield* pinned.json) as { id: string };
        const response = yield* send(`/favorites/${id}/used`, 'POST');
        expect(response.status).toBe(204);
        const responseText = yield* response.text;
        expect(responseText).toBe('');
      }),
    ));

  it('takes a planned meal back', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const planned = yield* send('/planned', 'POST', {
          date: '2026-11-05',
          mealType: 'dinner',
          title: 'Soupe',
          totalKcal: 300,
          minutes: 20,
          ingredients: [],
        });
        const { id } = (yield* planned.json) as { id: string };
        expect((yield* send(`/planned/${id}`, 'DELETE')).status).toBe(204);
        expect((yield* send(`/planned/${id}`, 'DELETE')).status).toBe(404);
      }),
    ));

  it('takes a line off the shopping list', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const added = yield* send('/shopping', 'POST', { name: 'Riz' });
        const { id } = (yield* added.json) as { id: string };
        expect((yield* send(`/shopping/${id}`, 'DELETE')).status).toBe(204);
        expect((yield* send(`/shopping/${id}`, 'DELETE')).status).toBe(404);
      }),
    ));

  it('starts the coach thread over', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        expect((yield* send('/coach/messages', 'DELETE')).status).toBe(204);
        const answer = yield* send('/coach/messages');
        const thread = (yield* answer.json) as { messages: unknown[] };
        expect(thread.messages).toEqual([]);
      }),
    ));

  it('forgets the account last of all', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        // Its own account, so the scenarios that share the other one keep it.
        const signIn = yield* Effect.promise(() => signInAs(api.url, SecureRandom.uuidV4Unsafe()));
        const own = signIn.body.accessToken;
        expect((yield* send('/me', 'DELETE', undefined, own)).status).toBe(204);
        expect((yield* send('/me', 'GET', undefined, own)).status).toBe(401);
      }),
    ));
});
