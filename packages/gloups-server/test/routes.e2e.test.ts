import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { startTestApi, type TestApi } from './test-api';

/** The routes no other scenario reaches, each answered as the app expects. */
describe('routes on the edge of the journal', () => {
  let api: TestApi;
  let token: string;
  const sqlite = gzipSync('plain sqlite');
  const delta = gzipSync('{"changed":[]}');

  function send(path: string, method = 'GET', body?: unknown) {
    return fetch(`${api.url}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      decompress: false,
    } as RequestInit);
  }

  const line = (name: string) => ({
    name,
    quantity: 100,
    unit: 'g',
    kcal: 130,
    proteinG: 3,
    carbG: 28,
    fatG: 1,
  });

  async function noted() {
    const created = await send('/meals', 'POST', { items: [line('Riz'), line('Pomme')] });
    return ((await created.json()) as { meal: { id: string; items: { id: string }[] } }).meal;
  }

  beforeAll(async () => {
    api = await startTestApi();
    const directory = api.env.GLOUPS_CATALOG_DIR;
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'catalog-fr.sqlite.gz'), sqlite);
    await writeFile(join(directory, 'catalog-fr.delta.json.gz'), delta);
    await writeFile(
      join(directory, 'catalog-fr.json'),
      JSON.stringify({
        version: '2026-11-05',
        products: 2,
        bytes: sqlite.length,
        plainBytes: 12,
        country: 'fr',
        delta: { from: '2026-11-04', bytes: delta.length },
      }),
    );
    const signedIn = await fetch(`${api.url}/auth/anonymous`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ installationId: crypto.randomUUID() }),
    });
    token = ((await signedIn.json()) as { accessToken: string }).accessToken;
  });

  afterAll(() => api.close());

  it('reads the offline manifest whole', async () => {
    const response = await send('/catalog/offline/manifest');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      version: '2026-11-05',
      products: 2,
      bytes: sqlite.length,
      plainBytes: 12,
      country: 'fr',
      delta: { from: '2026-11-04', bytes: delta.length },
    });
  });

  it('sends the offline catalogue gzipped, with its length', async () => {
    const response = await send('/catalog/offline/catalog.sqlite');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/vnd.sqlite3');
    expect(response.headers.get('content-encoding')).toBe('gzip');
    expect(response.headers.get('content-length')).toBe(String(sqlite.length));
    expect(response.headers.get('cache-control')).toBe('private, max-age=3600');
    expect(response.headers.get('content-disposition')).toBe('inline');
    expect(response.headers.get('etag')).toMatch(/^"[\da-f]+-[\da-f]+"$/);
    expect(response.headers.get('last-modified')).not.toBeNull();
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(sqlite));
  });

  it('sends the delta gzipped, with its length', async () => {
    const response = await send('/catalog/offline/delta.json');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(response.headers.get('content-encoding')).toBe('gzip');
    expect(response.headers.get('content-length')).toBe(String(delta.length));
    expect(response.headers.get('content-disposition')).toBeNull();
  });

  it('sends the privacy page to the website', async () => {
    const response = await fetch(`${api.url}/privacy`, { redirect: 'manual' });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('https://gloups.app/privacy');
  });

  it('splits a meal in two', async () => {
    const meal = await noted();
    const response = await send(`/meals/${meal.id}/split`, 'POST', { itemIds: [meal.items[0].id] });
    expect(response.status).toBe(201);
    const { left, taken } = (await response.json()) as Record<string, { id: string; items: unknown[] }>;
    expect(left.items).toHaveLength(1);
    expect(taken.items).toHaveLength(1);
    expect(left.id).not.toBe(taken.id);
  });

  it('counts a favourite as used', async () => {
    const meal = await noted();
    const pinned = await send('/favorites', 'POST', { mealId: meal.id });
    const { id } = (await pinned.json()) as { id: string };
    const response = await send(`/favorites/${id}/used`, 'POST');
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
  });

  it('takes a planned meal back', async () => {
    const planned = await send('/planned', 'POST', {
      date: '2026-11-05',
      mealType: 'dinner',
      title: 'Soupe',
      totalKcal: 300,
      minutes: 20,
      ingredients: [],
    });
    const { id } = (await planned.json()) as { id: string };
    expect((await send(`/planned/${id}`, 'DELETE')).status).toBe(204);
    expect((await send(`/planned/${id}`, 'DELETE')).status).toBe(404);
  });

  it('takes a line off the shopping list', async () => {
    const added = await send('/shopping', 'POST', { name: 'Riz' });
    const { id } = (await added.json()) as { id: string };
    expect((await send(`/shopping/${id}`, 'DELETE')).status).toBe(204);
    expect((await send(`/shopping/${id}`, 'DELETE')).status).toBe(404);
  });

  it('starts the coach thread over', async () => {
    expect((await send('/coach/messages', 'DELETE')).status).toBe(204);
    const thread = (await (await send('/coach/messages')).json()) as { messages: unknown[] };
    expect(thread.messages).toEqual([]);
  });

  it('forgets the account last of all', async () => {
    expect((await send('/me', 'DELETE')).status).toBe(204);
    expect((await send('/me')).status).toBe(401);
  });
});
