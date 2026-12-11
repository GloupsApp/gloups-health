import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { like } from 'drizzle-orm';
import { Array as Arr, Context, Effect } from 'effect';
import { betterAuthDatabase } from '../src/account/infrastructure/better-auth-database';
import type { Database } from '../src/db/database';
import * as tables from '../src/db/schema';
import { instant } from './fixtures';
import { makeTestApi, testEffect, type TestApi } from './test-api';

type Verification = { id: string; identifier: string; value: string; expiresAt: Date };

/** Better Auth's storage, driven the way Better Auth drives it, on the real database. */
describe('Better Auth on the Effect database', () => {
  let app: TestApi;
  let db: Database['Service'];
  let adapter: ReturnType<ReturnType<typeof betterAuthDatabase>['database']>;

  const prefix = 'test-adapter-';
  const expiresAt = instant('2030-01-01T00:00:00.000Z');
  const verify = (identifier: string, value = 'v') =>
    adapter.create<Omit<Verification, 'id'>, Verification>({
      model: 'verification',
      data: { identifier: `${prefix}${identifier}`, value, expiresAt },
    });

  beforeAll(
    testEffect(function* () {
      app = yield* makeTestApi();
      db = app.db;
      adapter = betterAuthDatabase(db, Context.empty()).database({ advanced: { database: { generateId: 'uuid' } } });
    }),
  );

  afterAll(
    testEffect(function* () {
      yield* app?.closeEffect(
        Effect.gen(function* () {
          yield* db.delete(tables.verification).where(like(tables.verification.identifier, `${prefix}%`));
          yield* db.delete(tables.user).where(like(tables.user.email, `${prefix}%`));
        }),
      ) ?? Effect.void;
    }),
  );

  it(
    'creates a row and finds it by any field',
    testEffect(function* () {
      const created = yield* Effect.promise(() => verify('find', 'secret'));

      expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
      const found = yield* Effect.promise(() =>
        adapter.findOne<Verification>({
          model: 'verification',
          where: [{ field: 'identifier', value: `${prefix}find` }],
        }),
      );
      expect(found).toMatchObject({ id: created.id, value: 'secret', expiresAt });
    }),
  );

  it(
    'reads AND and OR clauses, comparisons and lists',
    testEffect(function* () {
      const [a, b] = [
        yield* Effect.promise(() => verify('ops-a', '1')),
        yield* Effect.promise(() => verify('ops-b', '2')),
      ];
      yield* Effect.promise(() => verify('ops-c', '3'));

      const either = yield* Effect.promise(() =>
        adapter.findMany<Verification>({
          model: 'verification',
          where: [
            { field: 'value', value: '1', connector: 'OR' },
            { field: 'value', value: '2', connector: 'OR' },
            { field: 'identifier', operator: 'starts_with', value: `${prefix}ops-` },
          ],
        }),
      );
      expect(Arr.map(either, (row) => row.id).sort()).toEqual([a.id, b.id].sort());

      const listed = yield* Effect.promise(() =>
        adapter.count({
          model: 'verification',
          where: [{ field: 'identifier', operator: 'in', value: [`${prefix}ops-a`, `${prefix}ops-c`] }],
        }),
      );
      expect(listed).toBe(2);
    }),
  );

  it(
    'takes a LIKE sign in a value literally',
    testEffect(function* () {
      yield* Effect.promise(() => verify('like_100%'));
      yield* Effect.promise(() => verify('likeX100Y'));

      const found = yield* Effect.promise(() =>
        adapter.findMany<Verification>({
          model: 'verification',
          where: [{ field: 'identifier', operator: 'contains', value: 'like_100%' }],
        }),
      );
      expect(Arr.map(found, (row) => row.identifier)).toEqual([`${prefix}like_100%`]);
    }),
  );

  it(
    'sorts, pages and picks columns',
    testEffect(function* () {
      for (const value of ['b', 'a', 'c']) yield* Effect.promise(() => verify(`page-${value}`, value));

      const page = yield* Effect.promise(() =>
        adapter.findMany<Pick<Verification, 'value'>>({
          model: 'verification',
          where: [{ field: 'identifier', operator: 'starts_with', value: `${prefix}page-` }],
          sortBy: { field: 'value', direction: 'desc' },
          limit: 2,
          offset: 1,
          select: ['value'],
        }),
      );
      expect(page).toEqual([{ value: 'b' }, { value: 'a' }]);
    }),
  );

  it(
    'updates one row, or many',
    testEffect(function* () {
      yield* Effect.promise(() => verify('update-1'));
      yield* Effect.promise(() => verify('update-2'));
      const where = [{ field: 'identifier', operator: 'starts_with' as const, value: `${prefix}update-` }];

      const one = yield* Effect.promise(() =>
        adapter.update<Verification>({ model: 'verification', where, update: { value: 'one' } }),
      );
      expect(one?.value).toBe('one');
      expect(
        yield* Effect.promise(() =>
          adapter.count({ model: 'verification', where: [...where, { field: 'value', value: 'one' }] }),
        ),
      ).toBe(1);

      expect(
        yield* Effect.promise(() => adapter.updateMany({ model: 'verification', where, update: { value: 'all' } })),
      ).toBe(2);
    }),
  );

  it(
    'consumes a single-use row exactly once when two ask together',
    testEffect(function* () {
      yield* Effect.promise(() => verify('consume', 'once'));
      const where = [{ field: 'identifier', value: `${prefix}consume` }];

      const results = yield* Effect.promise(() =>
        Promise.all([
          adapter.consumeOne<Verification>({ model: 'verification', where }),
          adapter.consumeOne<Verification>({ model: 'verification', where }),
        ]),
      );

      expect(Arr.filter(results, (row) => row !== null)).toHaveLength(1);
      expect(yield* Effect.promise(() => adapter.count({ model: 'verification', where }))).toBe(0);
    }),
  );

  it(
    'deletes what it is asked to and says how many',
    testEffect(function* () {
      yield* Effect.promise(() => verify('delete-1'));
      yield* Effect.promise(() => verify('delete-2'));

      const deleted = yield* Effect.promise(() =>
        adapter.deleteMany({
          model: 'verification',
          where: [{ field: 'identifier', operator: 'starts_with', value: `${prefix}delete-` }],
        }),
      );
      expect(deleted).toBe(2);
    }),
  );

  it(
    'undoes a whole transaction when Better Auth fails inside it, and hands its error back as is',
    testEffect(function* () {
      const refusal = new Error('synthetic refusal');

      const failed = adapter.transaction((trx) =>
        trx
          .create({
            model: 'user',
            data: {
              email: `${prefix}rollback@example.test`,
              emailVerified: false,
              name: '',
              createdAt: expiresAt,
              updatedAt: expiresAt,
            },
          })
          .then(() => {
            throw refusal;
          }),
      );

      expect(yield* Effect.promise(() => failed.catch((error: unknown) => error))).toBe(refusal);
      const kept = yield* Effect.promise(() =>
        adapter.findOne({ model: 'user', where: [{ field: 'email', value: `${prefix}rollback@example.test` }] }),
      );
      expect(kept).toBeNull();
    }),
  );

  it(
    'keeps a transaction that succeeds',
    testEffect(function* () {
      const id = yield* Effect.promise(() =>
        adapter.transaction((trx) =>
          trx
            .create<Record<string, unknown>, { id: string }>({
              model: 'user',
              data: {
                email: `${prefix}commit@example.test`,
                emailVerified: false,
                name: '',
                createdAt: expiresAt,
                updatedAt: expiresAt,
              },
            })
            .then((created) => created.id),
        ),
      );

      expect(
        yield* Effect.promise(() => adapter.findOne({ model: 'user', where: [{ field: 'id', value: id }] })),
      ).not.toBeNull();
    }),
  );
});
