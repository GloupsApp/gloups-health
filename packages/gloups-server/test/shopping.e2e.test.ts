import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';
import { dayKey } from '@gloups/contracts';
import { signInAs } from './sign-in';

describe('shopping list', () => {
  let app: TestApi;
  let db: Database['Service'];

  const today = dayKey(new Date(), 'Europe/Paris');

  beforeAll(async () => {
    app = await startTestApi();
    db = app.db;
  });

  /** A synthetic person of its own, with one dinner planned today. */
  async function withPlannedDinner(label: string) {
    const accessToken = (await signInAs(app.url, `test-shopping-${label}`)).body.accessToken;
    const planned = await request(app.url)
      .post('/planned')
      .set('authorization', `Bearer ${accessToken}`)
      .send({
        date: today,
        mealType: 'dinner',
        title: 'Cabillaud, riz, haricots',
        totalKcal: 512,
        minutes: 25,
        ingredients: [
          { name: 'Cabillaud', quantity: '2 filets' },
          { name: 'Citron', quantity: null },
        ],
      });
    return { accessToken, plannedId: planned.body.id as string };
  }

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-shopping-%')));
    });
  });

  it('takes what a planned meal needs, once', async () => {
    const { accessToken, plannedId } = await withPlannedDinner('once');
    const first = await request(app.url)
      .post(`/shopping/planned/${plannedId}`)
      .set('authorization', `Bearer ${accessToken}`);
    expect(first.status).toBe(201);
    expect(first.body.items).toHaveLength(2);
    expect(first.body.items[0].plannedDate).toBe(today);

    const again = await request(app.url)
      .post(`/shopping/planned/${plannedId}`)
      .set('authorization', `Bearer ${accessToken}`);
    expect(again.body.items).toHaveLength(2);
  });

  it('ticks a line and empties only what is ticked', async () => {
    const { accessToken, plannedId } = await withPlannedDinner('tick');
    await request(app.url)
      .post(`/shopping/planned/${plannedId}`)
      .set('authorization', `Bearer ${accessToken}`)
      .expect(201);
    const list = await request(app.url).get('/shopping').set('authorization', `Bearer ${accessToken}`);
    const id = list.body.items[0].id;

    const ticked = await request(app.url)
      .patch(`/shopping/${id}`)
      .set('authorization', `Bearer ${accessToken}`)
      .send({ checked: true });
    expect(ticked.body.checked).toBe(true);

    await request(app.url).delete('/shopping?only=checked').set('authorization', `Bearer ${accessToken}`).expect(204);

    const left = await request(app.url).get('/shopping').set('authorization', `Bearer ${accessToken}`);
    expect(left.body.items).toHaveLength(1);
    expect(left.body.items[0].checked).toBe(false);
  });

  it('takes a line typed by hand', async () => {
    const { accessToken } = (await signInAs(app.url, 'test-shopping-by-hand')).body;
    const added = await request(app.url)
      .post('/shopping')
      .set('authorization', `Bearer ${accessToken}`)
      .send({ name: 'Persil', quantity: null });
    expect(added.status).toBe(201);
    expect(added.body.plannedDate).toBeNull();
  });
});
