import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { DateTime, Effect } from 'effect';
import { like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';
import { dayKey } from '@gloups/contracts';
import { signInAs } from './sign-in';

describe('shopping list', () => {
  let app: TestApi;
  let db: Database['Service'];

  const today = DateTime.nowUnsafe().pipe(DateTime.toDateUtc, dayKey('Europe/Paris'));

  beforeAll(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        app = yield* Effect.promise(() => startTestApi());
        db = app.db;
      }),
    ),
  );

  /** A synthetic person of its own, with one dinner planned today. */
  const withPlannedDinner = Effect.fnUntraced(function* (label: string) {
    const accessToken = (yield* Effect.promise(() => signInAs(app.url, `test-shopping-${label}`))).body.accessToken;
    const planned = yield* Effect.promise(() =>
      request(app.url)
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
        }),
    );
    return { accessToken, plannedId: planned.body.id as string };
  });

  afterAll(() =>
    app?.close(() =>
      Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-shopping-%')).pipe(Effect.asVoid)),
    ),
  );

  it('takes what a planned meal needs, once', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { accessToken, plannedId } = yield* withPlannedDinner('once');
        const first = yield* Effect.promise(() =>
          request(app.url).post(`/shopping/planned/${plannedId}`).set('authorization', `Bearer ${accessToken}`),
        );
        expect(first.status).toBe(201);
        expect(first.body.items).toHaveLength(2);
        expect(first.body.items[0].plannedDate).toBe(today);

        const again = yield* Effect.promise(() =>
          request(app.url).post(`/shopping/planned/${plannedId}`).set('authorization', `Bearer ${accessToken}`),
        );
        expect(again.body.items).toHaveLength(2);
      }),
    ));

  it('ticks a line and empties only what is ticked', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { accessToken, plannedId } = yield* withPlannedDinner('tick');
        yield* Effect.promise(() =>
          request(app.url)
            .post(`/shopping/planned/${plannedId}`)
            .set('authorization', `Bearer ${accessToken}`)
            .expect(201),
        );
        const list = yield* Effect.promise(() =>
          request(app.url).get('/shopping').set('authorization', `Bearer ${accessToken}`),
        );
        const id = list.body.items[0].id;

        const ticked = yield* Effect.promise(() =>
          request(app.url)
            .patch(`/shopping/${id}`)
            .set('authorization', `Bearer ${accessToken}`)
            .send({ checked: true }),
        );
        expect(ticked.body.checked).toBe(true);

        yield* Effect.promise(() =>
          request(app.url).delete('/shopping?only=checked').set('authorization', `Bearer ${accessToken}`).expect(204),
        );

        const left = yield* Effect.promise(() =>
          request(app.url).get('/shopping').set('authorization', `Bearer ${accessToken}`),
        );
        expect(left.body.items).toHaveLength(1);
        expect(left.body.items[0].checked).toBe(false);
      }),
    ));

  it('takes a line typed by hand', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { accessToken } = (yield* Effect.promise(() => signInAs(app.url, 'test-shopping-by-hand'))).body;
        const added = yield* Effect.promise(() =>
          request(app.url)
            .post('/shopping')
            .set('authorization', `Bearer ${accessToken}`)
            .send({ name: 'Persil', quantity: null }),
        );
        expect(added.status).toBe(201);
        expect(added.body.plannedDate).toBeNull();
      }),
    ));
});
