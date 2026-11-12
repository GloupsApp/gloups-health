import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { like } from 'drizzle-orm';
import { Context, Effect } from 'effect';
import { betterAuthDatabase } from '../src/account/infrastructure/better-auth-database';
import type { Database } from '../src/db/database';
import * as tables from '../src/db/schema';
import { startTestApi, type TestApi } from './test-api';

type Verification = { id: string; identifier: string; value: string; expiresAt: Date };

/** Better Auth's storage, driven the way Better Auth drives it, on the real database. */
describe('Better Auth on the Effect database', () => {
  let app: TestApi;
  let db: Database['Service'];
  let adapter: ReturnType<ReturnType<typeof betterAuthDatabase>['database']>;

  const prefix = 'test-adapter-';
  const expiresAt = new Date('2030-01-01T00:00:00.000Z');
  const verify = (identifier: string, value = 'v') =>
    adapter.create<Omit<Verification, 'id'>, Verification>({
      model: 'verification',
      data: { identifier: `${prefix}${identifier}`, value, expiresAt },
    });

  beforeAll(async () => {
    app = await startTestApi();
    db = app.db;
    adapter = betterAuthDatabase(db, Context.empty()).database({ advanced: { database: { generateId: 'uuid' } } });
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.verification).where(like(tables.verification.identifier, `${prefix}%`)));
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, `${prefix}%`)));
    });
  });

  it('creates a row and finds it by any field', async () => {
    const created = await verify('find', 'secret');

    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    const found = await adapter.findOne<Verification>({
      model: 'verification',
      where: [{ field: 'identifier', value: `${prefix}find` }],
    });
    expect(found).toMatchObject({ id: created.id, value: 'secret', expiresAt });
  });

  it('reads AND and OR clauses, comparisons and lists', async () => {
    const [a, b] = [await verify('ops-a', '1'), await verify('ops-b', '2')];
    await verify('ops-c', '3');

    const either = await adapter.findMany<Verification>({
      model: 'verification',
      where: [
        { field: 'value', value: '1', connector: 'OR' },
        { field: 'value', value: '2', connector: 'OR' },
        { field: 'identifier', operator: 'starts_with', value: `${prefix}ops-` },
      ],
    });
    expect(either.map((row) => row.id).sort()).toEqual([a.id, b.id].sort());

    const listed = await adapter.count({
      model: 'verification',
      where: [{ field: 'identifier', operator: 'in', value: [`${prefix}ops-a`, `${prefix}ops-c`] }],
    });
    expect(listed).toBe(2);
  });

  it('takes a LIKE sign in a value literally', async () => {
    await verify('like_100%');
    await verify('likeX100Y');

    const found = await adapter.findMany<Verification>({
      model: 'verification',
      where: [{ field: 'identifier', operator: 'contains', value: 'like_100%' }],
    });
    expect(found.map((row) => row.identifier)).toEqual([`${prefix}like_100%`]);
  });

  it('sorts, pages and picks columns', async () => {
    for (const value of ['b', 'a', 'c']) await verify(`page-${value}`, value);

    const page = await adapter.findMany<Pick<Verification, 'value'>>({
      model: 'verification',
      where: [{ field: 'identifier', operator: 'starts_with', value: `${prefix}page-` }],
      sortBy: { field: 'value', direction: 'desc' },
      limit: 2,
      offset: 1,
      select: ['value'],
    });
    expect(page).toEqual([{ value: 'b' }, { value: 'a' }]);
  });

  it('updates one row, or many', async () => {
    await verify('update-1');
    await verify('update-2');
    const where = [{ field: 'identifier', operator: 'starts_with' as const, value: `${prefix}update-` }];

    const one = await adapter.update<Verification>({ model: 'verification', where, update: { value: 'one' } });
    expect(one?.value).toBe('one');
    expect(await adapter.count({ model: 'verification', where: [...where, { field: 'value', value: 'one' }] })).toBe(1);

    expect(await adapter.updateMany({ model: 'verification', where, update: { value: 'all' } })).toBe(2);
  });

  it('consumes a single-use row exactly once when two ask together', async () => {
    await verify('consume', 'once');
    const where = [{ field: 'identifier', value: `${prefix}consume` }];

    const results = await Promise.all([
      adapter.consumeOne<Verification>({ model: 'verification', where }),
      adapter.consumeOne<Verification>({ model: 'verification', where }),
    ]);

    expect(results.filter((row) => row !== null)).toHaveLength(1);
    expect(await adapter.count({ model: 'verification', where })).toBe(0);
  });

  it('deletes what it is asked to and says how many', async () => {
    await verify('delete-1');
    await verify('delete-2');

    const deleted = await adapter.deleteMany({
      model: 'verification',
      where: [{ field: 'identifier', operator: 'starts_with', value: `${prefix}delete-` }],
    });
    expect(deleted).toBe(2);
  });

  it('undoes a whole transaction when Better Auth fails inside it, and hands its error back as is', async () => {
    const refusal = new Error('synthetic refusal');

    const failed = adapter.transaction(async (trx) => {
      await trx.create({
        model: 'user',
        data: { email: `${prefix}rollback@example.test`, emailVerified: false, name: '', createdAt: expiresAt, updatedAt: expiresAt },
      });
      throw refusal;
    });

    expect(await failed.catch((error: unknown) => error)).toBe(refusal);
    const kept = await adapter.findOne({ model: 'user', where: [{ field: 'email', value: `${prefix}rollback@example.test` }] });
    expect(kept).toBeNull();
  });

  it('keeps a transaction that succeeds', async () => {
    const id = await adapter.transaction(async (trx) => {
      const created = await trx.create<Record<string, unknown>, { id: string }>({
        model: 'user',
        data: { email: `${prefix}commit@example.test`, emailVerified: false, name: '', createdAt: expiresAt, updatedAt: expiresAt },
      });
      return created.id;
    });

    expect(await adapter.findOne({ model: 'user', where: [{ field: 'id', value: id }] })).not.toBeNull();
  });
});
