import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PASSWORD_MIN_LENGTH } from '@gloups/contracts';
import { eq, like } from 'drizzle-orm';
import { Effect, String as Str } from 'effect';
import type { Database } from '../src/db/database';
import * as tables from '../src/db/schema';
import { request } from './http';
import { SYNTHETIC_PASSWORD, emailFor, signIn } from './sign-in';
import { makeTestApi, testEffect, type TestApi } from './test-api';

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe('sign-in', () => {
  let app: TestApi;
  let db: Database['Service'];

  const signUp = (label: string, extra: Record<string, unknown> = {}) =>
    request(app.url)
      .post('/api/auth/sign-up/email')
      .send({ email: emailFor(label), password: SYNTHETIC_PASSWORD, name: '', ...extra });

  const userOf = (label: string) => db.query.user.findFirst({ where: { email: emailFor(label) } });

  beforeAll(
    testEffect(function* () {
      app = yield* makeTestApi();
      db = app.db;
    }),
  );

  afterAll(
    testEffect(function* () {
      yield* app?.closeEffect(db.delete(tables.user).where(like(tables.user.email, 'test-auth-%'))) ?? Effect.void;
    }),
  );

  describe('with an email and a password', () => {
    it(
      'signs up and hands back a signed token that opens the API',
      testEffect(function* () {
        const response = yield* signUp('test-auth-new').expect(200);
        const token = response.headers['set-auth-token'];

        expect(token).toContain('.');
        expect(response.body.user.id).toEqual(expect.any(String));
        expect(response.body.user.email).toBe(emailFor('test-auth-new'));
        yield* request(app.url)
          .get('/me')
          .set(bearer(token ?? ''))
          .expect(200);
      }),
    );

    it(
      'signs in again with the same password',
      testEffect(function* () {
        const first = yield* signIn(app.url, 'test-auth-again');
        const second = yield* request(app.url)
          .post('/api/auth/sign-in/email')
          .send({ email: emailFor('test-auth-again'), password: SYNTHETIC_PASSWORD })
          .expect(200);

        expect(second.body.user.id).toBe(first.body.userId);
        yield* request(app.url)
          .get('/me')
          .set(bearer(second.headers['set-auth-token'] ?? ''))
          .expect(200);
      }),
    );

    it(
      'refuses a wrong password and an unknown address alike',
      testEffect(function* () {
        yield* signIn(app.url, 'test-auth-wrong');

        const wrong = yield* request(app.url)
          .post('/api/auth/sign-in/email')
          .send({ email: emailFor('test-auth-wrong'), password: 'not-the-password' })
          .expect(401);
        const unknown = yield* request(app.url)
          .post('/api/auth/sign-in/email')
          .send({ email: emailFor('test-auth-nobody'), password: SYNTHETIC_PASSWORD })
          .expect(401);

        expect(wrong.body).toEqual(unknown.body);
        // The app reads these codes to say what went wrong.
        expect(wrong.body.code).toBe('INVALID_EMAIL_OR_PASSWORD');
      }),
    );

    it(
      'refuses a second account on one address',
      testEffect(function* () {
        yield* signUp('test-auth-twice').expect(200);
        const again = yield* signUp('test-auth-twice').expect(422);

        expect(again.body.code).toMatch(/^USER_ALREADY_EXISTS/);
      }),
    );

    it(
      'refuses a password too short to resist guessing',
      testEffect(function* () {
        const short = yield* signUp('test-auth-short', { password: Str.repeat('a', PASSWORD_MIN_LENGTH - 1) }).expect(
          400,
        );

        expect(short.body.code).toBe('PASSWORD_TOO_SHORT');
        expect(yield* userOf('test-auth-short')).toBeUndefined();
      }),
    );
  });

  describe('what is kept', () => {
    it(
      'keeps the address, and no name, picture, place or device',
      testEffect(function* () {
        yield* request(app.url)
          .post('/api/auth/sign-up/email')
          .set({ 'user-agent': 'Synthetic/1.0 iPhone', 'x-forwarded-for': '203.0.113.7' })
          .send({
            email: emailFor('test-auth-kept'),
            password: SYNTHETIC_PASSWORD,
            name: 'Ada Lovelace',
            image: 'https://example.test/ada.png',
          })
          .expect(200);

        const kept = yield* userOf('test-auth-kept');
        expect(kept).toMatchObject({ email: emailFor('test-auth-kept'), name: '', image: null });
        const sessions = yield* db
          .select()
          .from(tables.session)
          .where(eq(tables.session.userId, kept?.id ?? ''));
        expect(sessions).toHaveLength(1);
        expect(sessions[0]).toMatchObject({ ipAddress: null, userAgent: null });
      }),
    );

    it(
      'sets no cookie: the app holds the token itself',
      testEffect(function* () {
        const response = yield* signUp('test-auth-cookie').expect(200);

        expect(response.headers['set-cookie']).toBeUndefined();
        expect(response.headers['set-auth-token']).toEqual(expect.any(String));
      }),
    );
  });

  describe('sessions', () => {
    it(
      'ends the session on sign-out',
      testEffect(function* () {
        const { body } = yield* signIn(app.url, 'test-auth-out');

        yield* request(app.url).post('/api/auth/sign-out').set(bearer(body.accessToken)).send({}).expect(200);

        yield* request(app.url).get('/me').set(bearer(body.accessToken)).expect(401);
      }),
    );

    it(
      'refuses the bare session token: only the signed one opens the API',
      testEffect(function* () {
        const response = yield* signUp('test-auth-bare').expect(200);

        yield* request(app.url).get('/me').set(bearer(response.body.token)).expect(401);
      }),
    );

    it(
      'refuses a token whose account was deleted',
      testEffect(function* () {
        const created = yield* signIn(app.url, 'test-auth-gone');

        yield* request(app.url).delete('/me').set(bearer(created.body.accessToken)).expect(204);

        const answer = yield* request(app.url).get('/me').set(bearer(created.body.accessToken)).expect(401);
        expect(answer.body.message).toBe('invalid_access_token');
        const accounts = yield* db.select().from(tables.account).where(eq(tables.account.userId, created.body.userId));
        expect(accounts).toEqual([]);
      }),
    );

    it(
      'takes the subscription with the account, and keeps what it cost under no name',
      testEffect(function* () {
        const created = yield* signIn(app.url, 'test-auth-paying');
        const userId: string = created.body.userId;
        yield* request(app.url)
          .post('/billing/webhook')
          .send({ event: { type: 'INITIAL_PURCHASE', app_user_id: userId, product_id: 'gloups_monthly' } })
          .expect(200);
        const [spent] = yield* db
          .insert(tables.aiSpend)
          .values({ userId, purpose: 'text', model: 'model', costUsd: 0.01 })
          .returning({ id: tables.aiSpend.id });

        yield* request(app.url).delete('/me').set(bearer(created.body.accessToken)).expect(204);

        const subscriptions = yield* db
          .select()
          .from(tables.subscription)
          .where(eq(tables.subscription.userId, userId));
        expect(subscriptions).toEqual([]);
        const kept = yield* db
          .select({ userId: tables.aiSpend.userId })
          .from(tables.aiSpend)
          .where(eq(tables.aiSpend.id, spent.id));
        expect(kept).toEqual([{ userId: null }]);
        yield* db.delete(tables.aiSpend).where(eq(tables.aiSpend.id, spent.id));
      }),
    );

    it(
      'lets a deleted address sign up afresh',
      testEffect(function* () {
        const first = yield* signIn(app.url, 'test-auth-return');
        yield* request(app.url).delete('/me').set(bearer(first.body.accessToken)).expect(204);

        const second = yield* signIn(app.url, 'test-auth-return');

        expect(second.body.userId).not.toBe(first.body.userId);
      }),
    );

    it(
      'refuses a call with no token, or one that was never issued',
      testEffect(function* () {
        const missing = yield* request(app.url).get('/days/2026-09-09').expect(401);
        const forged = yield* request(app.url).get('/me').set(bearer('forged.token')).expect(401);

        expect(missing.body.message).toBe('missing_access_token');
        expect(forged.body.message).toBe('invalid_access_token');
      }),
    );
  });

  describe('with Apple or Google', () => {
    it(
      'refuses an identity token that is not one',
      testEffect(function* () {
        for (const provider of ['apple', 'google']) {
          yield* request(app.url)
            .post('/api/auth/sign-in/social')
            .send({ provider, idToken: { token: 'not-an-identity-token' } })
            .expect(401);
        }
      }),
    );

    it(
      'knows no provider beyond the configured ones',
      testEffect(function* () {
        yield* request(app.url)
          .post('/api/auth/sign-in/social')
          .send({ provider: 'github', idToken: { token: 'not-an-identity-token' } })
          .expect(404);
      }),
    );
  });

  describe('requests', () => {
    it(
      'refuses a body larger than any sign-in',
      testEffect(function* () {
        yield* request(app.url)
          .post('/api/auth/sign-in/email')
          .send({ email: emailFor('test-auth-large'), password: Str.repeat('x', 70_000) })
          .expect(413);
      }),
    );
  });
});

describe('sign-in limits', () => {
  let app: TestApi;

  beforeAll(
    testEffect(function* () {
      app = yield* makeTestApi({ overrides: { NODE_ENV: 'development' } });
    }),
  );

  afterAll(
    testEffect(function* () {
      yield* app?.closeEffect() ?? Effect.void;
    }),
  );

  it(
    'holds password guessing to a few tries a minute',
    testEffect(function* () {
      const attempt = () =>
        request(app.url)
          .post('/api/auth/sign-in/email')
          .send({ email: emailFor('test-auth-guessed'), password: 'not-the-password' });

      const statuses = [];
      for (let tries = 0; tries < 6; tries += 1) statuses.push((yield* attempt()).status);

      expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
    }),
  );
});
