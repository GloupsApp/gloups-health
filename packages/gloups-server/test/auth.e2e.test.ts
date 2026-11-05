import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';

describe('auth', () => {
  let app: TestApi;
  let db: Database;

  beforeAll(async () => {
    app = await startTestApi();
    db = app.db;
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.installationId, 'test-auth-%')));
    });
  });

  it('creates a user on the first anonymous call', async () => {
    const response = await request(app.url).post('/auth/anonymous').send({ installationId: 'test-auth-1' }).expect(201);

    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body.refreshToken).toEqual(expect.any(String));
    expect(response.body.userId).toEqual(expect.any(String));
  });

  it('returns the same user for the same installation', async () => {
    const first = await request(app.url).post('/auth/anonymous').send({ installationId: 'test-auth-2' });
    const second = await request(app.url).post('/auth/anonymous').send({ installationId: 'test-auth-2' });

    expect(second.body.userId).toBe(first.body.userId);
  });

  it('exchanges a refresh token for a new pair', async () => {
    const created = await request(app.url).post('/auth/anonymous').send({ installationId: 'test-auth-3' });

    const refreshed = await request(app.url)
      .post('/auth/refresh')
      .send({ refreshToken: created.body.refreshToken })
      .expect(201);

    expect(refreshed.body.accessToken).toEqual(expect.any(String));
    expect(refreshed.body.refreshToken).not.toBe(created.body.refreshToken);
  });

  it('refuses a refresh token that was already used', async () => {
    const created = await request(app.url).post('/auth/anonymous').send({ installationId: 'test-auth-4' });

    await request(app.url).post('/auth/refresh').send({ refreshToken: created.body.refreshToken }).expect(201);

    await request(app.url).post('/auth/refresh').send({ refreshToken: created.body.refreshToken }).expect(401);
  });

  it('rotates a refresh token exactly once when requests arrive together', async () => {
    const { body } = await request(app.url)
      .post('/auth/anonymous')
      .send({ installationId: 'test-auth-concurrent' })
      .expect(201);

    const rotate = (refreshToken: string) => request(app.url).post('/auth/refresh').send({ refreshToken });
    const responses = await Promise.all([rotate(body.refreshToken), rotate(body.refreshToken)]);

    expect(responses.map((response) => response.status).sort((a, b) => a - b)).toEqual([201, 401]);
    const winner = responses.find((response) => response.status === 201);
    expect(winner?.body.refreshToken).toEqual(expect.any(String));
    await rotate(winner?.body.refreshToken).expect(201);
  });

  it('rejects a body without an installation identifier', async () => {
    await request(app.url).post('/auth/anonymous').send({}).expect(400);
  });

  it('refuses a token whose account no longer exists', async () => {
    const created = await request(app.url).post('/auth/anonymous').send({ installationId: 'test-auth-gone' });

    await Effect.runPromise(db.delete(tables.user).where(eq(tables.user.id, created.body.userId)));

    await request(app.url).get('/me').set('Authorization', `Bearer ${created.body.accessToken}`).expect(401);
  });

  it('refuses an unauthenticated call to a guarded route', async () => {
    await request(app.url).get('/days/2026-09-09').expect(401);
  });
});
