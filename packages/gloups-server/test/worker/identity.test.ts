import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Domain from '@alchemy.run/domain';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import * as Test from '@alchemy.run/test/Bun';
import { PersonId } from '@gloups/domain/Person.id';
import * as Alchemy from 'alchemy';
import { describe, expect } from 'bun:test';
import {
  Array as Arr,
  Clock,
  ConfigProvider,
  DateTime,
  Deferred,
  Effect,
  Fiber,
  Layer,
  Option,
  Schema,
  type Scope,
  Stream,
  String as Str,
} from 'effect';
import { Cookies, FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';
import { HttpApiClient } from 'effect/http-api';
import * as Socket from 'effect/socket/Socket';
import { AccountsDb } from '../../src/Identity/AccountsDb.ts';
import { JournalApi, ProbeApi } from './identity.model.ts';
import IdentityProbe from './identity.worker.ts';

const STAGE = 'pr-7';
/** A preview nobody told where its web is, nor any provider. */
const BARE_STAGE = 'pr-8';
const AUTH_SECRET = 'synthetic-secret-synthetic-secret-0001';
const WEB = 'http://localhost:3901';
const ELSEWHERE = 'https://elsewhere.example';
const PASSWORD = 'synthetic-password-1';
const GOOGLE_WEB = 'web.synthetic.apps.googleusercontent.com';
const GOOGLE_PHONE = 'ios.synthetic.apps.googleusercontent.com';
const APPLE_APP = 'app.gloups.synthetic';
const APPLE_WEB = 'app.gloups.synthetic.web';
const GOOGLE_SECRET = 'synthetic-google-secret';

const providers = Layer.mergeAll(Cloudflare.providers(), DomainCloudflare.providers());

const Stack = Alchemy.Stack(
  'IdentityProbe',
  { providers, state: Alchemy.inMemoryState() },
  Effect.gen(function* () {
    const { url } = yield* IdentityProbe;
    const accounts = yield* AccountsDb;
    return { url: url.as<string>(), accounts: accounts.Props };
  }),
);

const { test, beforeAll, afterAll, deploy, destroy } = Test.make({
  providers,
  state: Alchemy.inMemoryState(),
  dev: true,
});

const Json = Schema.fromJsonString(Schema.Unknown);
const toJson = (value: unknown) => Schema.encodeEffect(Json)(value).pipe(Effect.orDie);
const base64url = (bytes: ArrayBuffer | string) =>
  (typeof bytes === 'string' ? Buffer.from(bytes) : Buffer.from(bytes)).toString('base64url');

const RSA = {
  name: 'RSASSA-PKCS1-v1_5',
  modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]),
  hash: 'SHA-256',
};
const newProviderKey = Effect.promise(() => crypto.subtle.generateKey(RSA, true, ['sign', 'verify']));

const settings = (env: Record<string, string>) =>
  Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env }));

const setup = Effect.gen(function* () {
  // Google and Apple both sign with this one.
  const provider = yield* newProviderKey;
  const publicKey = yield* Effect.promise(() => crypto.subtle.exportKey('jwk', provider.publicKey));
  const providerKeys = yield* toJson({ keys: [{ ...publicKey, kid: 'synthetic', alg: 'RS256', use: 'sig' }] });
  // Gloups signs its Apple secret with this one.
  const apple = yield* Effect.promise(() =>
    crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']),
  );
  const applePrivate = yield* Effect.promise(() => crypto.subtle.exportKey('pkcs8', apple.privateKey));

  const env = {
    SYNTHETIC_PROVIDER_KEYS: providerKeys,
    BETTER_AUTH_SECRET: AUTH_SECRET,
    GLOUPS_WEB_URL: WEB,
    GOOGLE_CLIENT_IDS: `${GOOGLE_WEB},${GOOGLE_PHONE}`,
    GOOGLE_CLIENT_SECRET: GOOGLE_SECRET,
    APPLE_AUDIENCES: APPLE_APP,
    APPLE_WEB_SERVICE_ID: APPLE_WEB,
    APPLE_TEAM_ID: 'SYNTHTEAM1',
    APPLE_KEY_ID: 'SYNTHKEY01',
    APPLE_PRIVATE_KEY: Buffer.from(applePrivate).toString('base64'),
  };
  const { accounts, url } = yield* deploy(Stack, { stage: STAGE }).pipe(settings(env));
  return { accounts, origin: new URL(url).origin, providerKey: provider.privateKey, appleKey: apple.publicKey };
});

const deployed = beforeAll(setup, { timeout: 180_000 });
afterAll(destroy(Stack, { stage: STAGE }));

/** What a test sends: headers, and at most one body. */
interface Call {
  readonly headers?: Readonly<Record<string, string>>;
  readonly json?: unknown;
  readonly form?: Readonly<Record<string, string>>;
}

/** One request, whatever its status, its redirect handed back rather than followed. */
const send = Effect.fnUntraced(function* (method: 'GET' | 'POST', target: string, call: Call = {}) {
  const { origin } = yield* deployed;
  let request = HttpClientRequest.make(method)(new URL(target, origin), { headers: call.headers ?? {} });
  if (call.json !== undefined) request = HttpClientRequest.bodyJsonUnsafe(request, call.json);
  if (call.form !== undefined) request = HttpClientRequest.bodyUrlParams(request, call.form);
  return yield* HttpClient.execute(request).pipe(
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: 'manual' }),
  );
});

const post = (path: string, call: Call = {}) => send('POST', path, { json: {}, ...call });
const cookiesOf = (response: HttpClientResponse.HttpClientResponse) => Cookies.toCookieHeader(response.cookies);
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const bodyOf = HttpClientResponse.schemaBodyJson;

const Account = bodyOf(Schema.Struct({ user: Schema.Struct({ id: PersonId }) }));
const Refusal = bodyOf(Schema.Struct({ code: Schema.String }));
const Next = bodyOf(Schema.Struct({ url: Schema.String }));

const emailFor = (label: string) => `${label}@example.test`;

/** Signs a synthetic person up, as the app does or as the web does. */
const signUp = Effect.fnUntraced(function* (label: string, headers: Readonly<Record<string, string>> = {}) {
  const response = yield* post('/api/auth/sign-up/email', {
    headers,
    json: { email: emailFor(label), password: PASSWORD, name: '' },
  });
  expect(response.status).toBe(200);
  const { user } = yield* Account(response);
  return { id: user.id, token: response.headers['set-auth-token'] ?? '', cookie: cookiesOf(response) };
});

const probe = Effect.gen(function* () {
  const { origin } = yield* deployed;
  return (yield* HttpApiClient.make(ProbeApi, { baseUrl: origin })).probe;
});

const rows = Effect.fnUntraced(function* (sql: string, ...values: readonly unknown[]) {
  const { sql: run } = yield* probe;
  const answer = yield* run({ payload: { sql, values } });
  expect(answer.failure).toBe('');
  return answer.rows;
});

/** The journal's own client, over HTTP and WebSockets that carry these headers. */
const journal = Effect.fnUntraced(function* (headers: Readonly<Record<string, string>>) {
  const { origin } = yield* deployed;
  const http = Layer.effect(
    HttpClient.HttpClient,
    HttpClient.HttpClient.pipe(Effect.map(HttpClient.mapRequest(HttpClientRequest.setHeaders(headers)))),
  );
  const sockets = Layer.succeed(
    Socket.WebSocketConstructor,
    // Bun's own socket takes headers, which the browser's type does not know.
    (url, protocols): WebSocket => Reflect.construct(WebSocket, [url, { headers, protocols }]),
  );
  const protocol = Domain.protocolWebSocket(`${origin}/api`).pipe(Layer.provide([http, sockets]));
  return yield* JournalApi.client.pipe(Effect.provide(protocol));
});

/** Runs this, and expects it to answer that. */
const answers = <A, E, R>(effect: Effect.Effect<A, E, R>, expected: unknown) =>
  Effect.map(effect, (answer) => {
    expect<unknown>(answer).toEqual(expected);
  });

const tagOf = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.flip,
    Effect.map(({ _tag }) => _tag),
  );

/** Whether these headers open the journal: to write in it, and to follow it. */
const opens = Effect.fnUntraced(function* (person: PersonId, headers: Readonly<Record<string, string>>) {
  const api = yield* journal(headers);
  const command = yield* api.Jot({ person, text: 'opened' }).pipe(Effect.as('open'), Effect.catch(({ _tag }) => Effect.succeed(_tag)));
  const live = yield* api.Notes.watch(person).pipe(
    Stream.runHead,
    Effect.timeout('20 seconds'),
    Effect.as('open'),
    Effect.catch(({ _tag }) => Effect.succeed(_tag)),
  );
  return { command, live };
});
const OPEN = { command: 'open', live: 'open' };
const CLOSED = { command: 'Unauthorized', live: 'Unauthorized' };

const works = <A, E>(name: string, body: Effect.Effect<A, E, HttpClient.HttpClient | Scope.Scope>) =>
  test(name, body.pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)), { timeout: 60_000 });

describe('the app, with a password', () => {
  works(
    'signs up, writes and follows its journal, and is out as soon as it signs out',
    Effect.gen(function* () {
      const sam = yield* signUp('sam');
      const api = yield* journal(bearer(sam.token));
      // The phone's client writes the token of a call inside its message.
      const quiet = yield* journal({});
      yield* answers(quiet.Notes.get(sam.id, { headers: bearer(sam.token) }), null);
      const followed = yield* api.Notes.watch(sam.id).pipe(
        Stream.filter(({ state }) => state?.texts.length === 1),
        Stream.runHead,
        Effect.timeout('20 seconds'),
        Effect.forkChild,
      );
      yield* api.Jot({ person: sam.id, text: 'eggs' });
      const seen = yield* Fiber.join(followed);
      expect(Option.map(seen, ({ state }) => state?.texts)).toEqual(Option.some(['eggs']));

      const again = yield* post('/api/auth/sign-in/email', { json: { email: emailFor('sam'), password: PASSWORD } });
      expect(again.status).toBe(200);
      const { user } = yield* Account(again);
      expect(user.id).toBe(sam.id);

      const out = yield* post('/api/auth/sign-out', { headers: bearer(sam.token) });
      expect(out.status).toBe(200);
      yield* answers(opens(sam.id, bearer(sam.token)), CLOSED);
      // Only that session ended.
      yield* answers(opens(sam.id, bearer(again.headers['set-auth-token'] ?? '')), OPEN);
    }),
  );

  works(
    'stops following soon after its session ended elsewhere',
    Effect.gen(function* () {
      const tom = yield* signUp('tom');
      const api = yield* journal(bearer(tom.token));
      const open = yield* Deferred.make<void>();
      const followed = yield* api.Notes.watch(tom.id).pipe(
        Stream.tap(() => Deferred.succeed(open, undefined)),
        Stream.runDrain,
        tagOf,
        Effect.timeout('20 seconds'),
        Effect.forkChild,
      );
      yield* Deferred.await(open);
      const out = yield* post('/api/auth/sign-out', { headers: bearer(tom.token) });
      expect(out.status).toBe(200);
      yield* answers(Fiber.join(followed), 'Unauthorized');
    }),
  );

  works(
    'reaches only its own journal',
    Effect.gen(function* () {
      const alex = yield* signUp('alex');
      const robin = yield* signUp('robin');
      // A phone names an origin of its own on a WebSocket. Its token counts all the same.
      yield* answers(opens(robin.id, { ...bearer(robin.token), origin: ELSEWHERE }), OPEN);
      yield* answers(opens(alex.id, bearer(robin.token)), { command: 'NotYours', live: 'NotYours' });
    }),
  );

  works(
    'is refused with no token, a forged one, or one without its signature',
    Effect.gen(function* () {
      const kim = yield* signUp('kim');
      const [bare] = Str.split(kim.token, '.');
      yield* answers(rows('SELECT "userId" FROM session WHERE token = ?', bare), [{ userId: kim.id }]);
      for (const headers of [{}, bearer('forged.token'), bearer(bare)]) {
        yield* answers(opens(kim.id, headers), CLOSED);
        const beside = yield* send('GET', '/api/whoami', { headers });
        expect(beside.status).toBe(401);
      }
    }),
  );

  works(
    'is told why a password does not do',
    Effect.gen(function* () {
      yield* signUp('lee');
      const attempt = (path: string, email: string, password: string) =>
        post(`/api/auth/${path}/email`, { json: { email: emailFor(email), password, name: '' } }).pipe(
          Effect.flatMap((response) =>
            Refusal(response).pipe(Effect.map(({ code }) => [response.status, code] as const)),
          ),
        );
      const wrong = [401, 'INVALID_EMAIL_OR_PASSWORD'] as const;
      yield* answers(attempt('sign-in', 'lee', 'not-the-password'), wrong);
      yield* answers(attempt('sign-in', 'nobody', PASSWORD), wrong);
      yield* answers(attempt('sign-up', 'too-short', 'short'), [400, 'PASSWORD_TOO_SHORT']);
      const [status, code] = yield* attempt('sign-up', 'lee', PASSWORD);
      expect(status).toBe(422);
      expect(code).toStartWith('USER_ALREADY_EXISTS');
    }),
  );

  works(
    'never gets a cookie, and is not known by one',
    Effect.gen(function* () {
      const phone = yield* signUp('phone');
      expect(phone.cookie).toBe('');
      const session = yield* send('GET', '/api/auth/get-session', { headers: bearer(phone.token) });
      expect(session.status).toBe(200);
      expect(cookiesOf(session)).toBe('');
    }),
  );
});

/** An identity token as Google or Apple signs it, for this audience and this person there. */
const identityToken = Effect.fnUntraced(function* (
  provider: 'google' | 'apple',
  audience: string,
  subject: string,
  claims: Readonly<Record<string, unknown>> = {},
  signedWith?: CryptoKey,
) {
  const { providerKey } = yield* deployed;
  const now = yield* Effect.map(Clock.currentTimeMillis, (millis) => Math.floor(millis / 1000));
  const header = yield* toJson({ alg: 'RS256', kid: 'synthetic' });
  const body = yield* toJson({
    iss: provider === 'google' ? 'https://accounts.google.com' : 'https://appleid.apple.com',
    aud: audience,
    sub: subject,
    iat: now,
    exp: now + 600,
    email: emailFor(subject),
    email_verified: true,
    name: 'Ada Lovelace',
    picture: 'https://example.test/ada.png',
    ...claims,
  });
  const signing = `${base64url(header)}.${base64url(body)}`;
  const signature = yield* Effect.promise(() =>
    crypto.subtle.sign(RSA.name, signedWith ?? providerKey, new TextEncoder().encode(signing)),
  );
  return `${signing}.${base64url(signature)}`;
});

const nativeSignIn = (provider: string, token: string, nonce?: string) =>
  post('/api/auth/sign-in/social', {
    json: {
      provider,
      idToken: { token, accessToken: 'synthetic-access', refreshToken: 'synthetic-refresh', ...(nonce === undefined ? {} : { nonce }) },
    },
  });

/** A whole trip through the provider's page, as the web's browser makes it. */
const webSignIn = Effect.fnUntraced(function* (provider: 'google' | 'apple', subject: string) {
  const { origin } = yield* deployed;
  const started = yield* post('/api/auth/sign-in/social', {
    headers: { origin: WEB },
    json: { provider, callbackURL: `${WEB}/`, disableRedirect: true },
  });
  expect(started.status).toBe(200);
  const { url } = yield* Next(started);
  const page = new URL(url);
  const state = page.searchParams.get('state') ?? '';
  expect(page.searchParams.get('redirect_uri')).toBe(`${origin}/api/auth/callback/${provider}`);

  const code = yield* identityToken(provider, page.searchParams.get('client_id') ?? '', subject);
  const callback = `/api/auth/callback/${provider}`;
  const query = `?${new URLSearchParams({ code, state }).toString()}`;
  let target = `${callback}${query}`;
  if (provider === 'apple') {
    // Apple's page posts from its own site, so the browser holds the cookie back until the redirect.
    const posted = yield* post(callback, {
      json: undefined,
      form: { code, state },
      headers: { origin: 'https://appleid.apple.com' },
    });
    expect(posted.status).toBe(302);
    target = posted.headers.location ?? '';
  }
  const back = yield* send('GET', target, { headers: { cookie: cookiesOf(started), origin: 'null' } });
  expect(back.status).toBe(302);
  expect(back.headers.location).toBe(`${WEB}/`);
  return { page, cookie: cookiesOf(back) };
});

describe('Apple and Google', () => {
  for (const [provider, audience] of [
    ['google', GOOGLE_PHONE],
    ['google', GOOGLE_WEB],
    ['apple', APPLE_APP],
    ['apple', APPLE_WEB],
  ] as const) {
    works(
      `${provider} signs someone in from the phone with a token for ${audience}`,
      Effect.gen(function* () {
        const subject = `${provider}-${audience}`;
        const token = yield* identityToken(provider, audience, subject, { nonce: 'synthetic-nonce' });
        const first = yield* nativeSignIn(provider, token, 'synthetic-nonce');
        expect(first.status).toBe(200);
        const { user } = yield* Account(first);
        yield* answers(opens(user.id, bearer(first.headers['set-auth-token'] ?? '')), OPEN);

        const second = yield* identityToken(provider, audience, subject).pipe(
          Effect.flatMap((fresh) => nativeSignIn(provider, fresh)),
          Effect.flatMap(Account),
        );
        expect(second.user.id).toBe(user.id);
      }),
    );
  }

  works(
    'refuses a token that is not theirs, not for Gloups, too old, or for another request',
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const stranger = yield* newProviderKey;
      const past = { iat: Math.floor(now / 1000) - 7200, exp: Math.floor(now / 1000) - 3600 };
      for (const [provider, audience] of [
        ['google', GOOGLE_PHONE],
        ['apple', APPLE_APP],
      ] as const) {
        const subject = `${provider}-refused`;
        const tokens = yield* Effect.all([
          identityToken(provider, audience, subject, {}, stranger.privateKey),
          identityToken(provider, 'someone.elses.app', subject),
          identityToken(provider, audience, subject, { iss: 'https://elsewhere.example' }),
          identityToken(provider, audience, subject, past),
          Effect.succeed('not-an-identity-token'),
        ], { concurrency: 'unbounded' });
        for (const token of tokens) {
          const refused = yield* nativeSignIn(provider, token);
          expect(refused.status).toBe(401);
        }
        const replayed = yield* identityToken(provider, audience, subject, { nonce: 'first' }).pipe(
          Effect.flatMap((token) => nativeSignIn(provider, token, 'second')),
        );
        expect(replayed.status).toBe(401);
        yield* answers(rows('SELECT id FROM "user" WHERE email = ?', emailFor(subject)), []);
      }
    }),
  );

  works(
    'does not join a provider to a password account nobody proved they own',
    Effect.gen(function* () {
      const taken = yield* signUp('taken');
      const token = yield* identityToken('google', GOOGLE_PHONE, 'taken');
      const refused = yield* nativeSignIn('google', token);
      expect(refused.status).toBe(401);
      yield* answers(rows('SELECT "providerId" FROM account WHERE "userId" = ?', taken.id), [
        { providerId: 'credential' },
      ]);
    }),
  );

  works(
    "signs in on the web through Apple, with a secret signed by Gloups' own key",
    Effect.gen(function* () {
      const { appleKey } = yield* deployed;
      const { page, cookie } = yield* webSignIn('apple', 'apple-web');
      expect(`${page.origin}${page.pathname}`).toBe('https://appleid.apple.com/auth/authorize');
      expect(page.searchParams.get('client_id')).toBe(APPLE_WEB);

      const { exchanged } = yield* probe;
      const sent = yield* Effect.map(exchanged(), (bodies) =>
        Arr.findFirst(Arr.map(bodies, (body) => new URLSearchParams(body)), (body) => body.get('client_id') === APPLE_WEB),
      ).pipe(Effect.flatMap(Effect.fromOption));
      const secret = sent.get('client_secret') ?? '';
      const [header, claims = '', signature = ''] = Str.split(secret, '.');
      const valid = yield* Effect.promise(() =>
        crypto.subtle.verify(
          { name: 'ECDSA', hash: 'SHA-256' },
          appleKey,
          Buffer.from(signature, 'base64url'),
          new TextEncoder().encode(`${header}.${claims}`),
        ),
      );
      expect(valid).toBe(true);
      const said = yield* Schema.decodeEffect(Json)(Buffer.from(claims, 'base64url').toString('utf8'));
      expect(said).toMatchObject({ iss: 'SYNTHTEAM1', sub: APPLE_WEB, aud: 'https://appleid.apple.com' });

      const whoami = yield* send('GET', '/api/whoami', { headers: { cookie } });
      expect(whoami.status).toBe(200);
    }),
  );

  works(
    'signs in on the web through Google',
    Effect.gen(function* () {
      const { page, cookie } = yield* webSignIn('google', 'google-web');
      expect(page.searchParams.get('client_id')).toBe(GOOGLE_WEB);
      const { exchanged } = yield* probe;
      const bodies = yield* exchanged();
      expect(Arr.some(bodies, (body) => new URLSearchParams(body).get('client_secret') === GOOGLE_SECRET)).toBe(true);
      const whoami = yield* send('GET', '/api/whoami', { headers: { cookie } });
      expect(whoami.status).toBe(200);
    }),
  );
});

describe('the web, with its cookie', () => {
  works(
    'writes, follows and signs out on its own origin',
    Effect.gen(function* () {
      const ana = yield* signUp('ana', { origin: WEB });
      const own = { cookie: ana.cookie, origin: WEB };
      expect(ana.cookie).not.toBe('');
      yield* answers(opens(ana.id, own), OPEN);

      const out = yield* post('/api/auth/sign-out', { headers: own });
      expect(out.status).toBe(200);
      yield* answers(opens(ana.id, own), CLOSED);
    }),
  );

  works(
    'refuses the cookie from another site, or with no origin on anything but a read',
    Effect.gen(function* () {
      const { cookie, id } = yield* signUp('noa', { origin: WEB });
      const status = (method: 'GET' | 'POST', origin?: string) =>
        send(method, '/api/whoami', { headers: { cookie, ...(origin === undefined ? {} : { origin }) } }).pipe(
          Effect.map((response) => response.status),
        );
      yield* answers(status('GET', WEB), 200);
      yield* answers(status('POST', WEB), 200);
      yield* answers(status('GET', ELSEWHERE), 401);
      yield* answers(status('POST', ELSEWHERE), 401);
      yield* answers(status('GET'), 200);
      yield* answers(status('POST'), 401);

      yield* answers(opens(id, { cookie, origin: ELSEWHERE }), CLOSED);
      yield* answers(opens(id, { cookie }), CLOSED);
    }),
  );

  works(
    'does not believe an origin written inside the message',
    Effect.gen(function* () {
      const { cookie, id } = yield* signUp('zoe', { origin: WEB });
      const forged = { headers: { origin: WEB } };
      const requests: readonly Record<string, string>[] = [{ cookie }, { cookie, origin: ELSEWHERE }];
      for (const headers of requests) {
        const api = yield* journal(headers);
        yield* answers(tagOf(api.Jot({ person: id, text: 'forged' }, forged)), 'Unauthorized');
        yield* answers(tagOf(api.Notes.get(id, forged)), 'Unauthorized');
      }
    }),
  );

  works(
    'keeps sign-in itself to the same rule',
    Effect.gen(function* () {
      const { cookie } = yield* signUp('max', { origin: WEB });
      const elsewhere = { cookie, origin: ELSEWHERE };
      const seen = yield* send('GET', '/api/auth/get-session', { headers: elsewhere });
      yield* answers(seen.json, null);
      yield* post('/api/auth/sign-out', { headers: elsewhere });
      const still = yield* send('GET', '/api/whoami', { headers: { cookie } });
      expect(still.status).toBe(200);

      const given = yield* post('/api/auth/sign-in/email', {
        headers: { origin: ELSEWHERE },
        json: { email: emailFor('max'), password: PASSWORD },
      });
      expect(given.status).toBe(403);
      expect(cookiesOf(given)).toBe('');
      expect(given.headers['access-control-allow-origin']).toBeUndefined();

      // This one succeeds, and answers a browser on the web with a cookie.
      const reads = (origin: string) =>
        post('/api/auth/sign-in/social', {
          headers: { origin },
          json: { provider: 'google', callbackURL: `${WEB}/`, disableRedirect: true },
        });
      yield* answers(Effect.map(reads(WEB), cookiesOf), expect.stringContaining('state'));
      const foreign = yield* reads(ELSEWHERE);
      expect(foreign.status).toBe(200);
      expect(cookiesOf(foreign)).toBe('');
    }),
  );
});

describe('what is kept', () => {
  works(
    'stays in Europe, and a session lasts sixty days unused',
    Effect.gen(function* () {
      const { accounts } = yield* deployed;
      expect(accounts.jurisdiction).toBe('eu');
      const max = yield* signUp('lasting');
      const now = yield* Clock.currentTimeMillis;
      const [session] = yield* rows('SELECT "expiresAt" FROM session WHERE "userId" = ?', max.id);
      const days = (Date.parse(String(session?.expiresAt)) - now) / 86_400_000;
      expect(days).toBeCloseTo(60, 1);
    }),
  );

  works(
    'is an address: no name, picture, place, device or provider token',
    Effect.gen(function* () {
      const whereabouts = { 'user-agent': 'Synthetic/1.0 iPhone', 'x-forwarded-for': '203.0.113.7' };
      const response = yield* post('/api/auth/sign-up/email', {
        headers: whereabouts,
        json: { email: emailFor('kept'), password: PASSWORD, name: 'Ada Lovelace', image: 'https://example.test/ada.png' },
      });
      expect(response.status).toBe(200);
      const token = yield* identityToken('google', GOOGLE_PHONE, 'kept-google');
      const native = yield* nativeSignIn('google', token);
      expect(native.status).toBe(200);
      yield* webSignIn('apple', 'kept-apple');

      const people = yield* rows(`SELECT id, name, image FROM "user" WHERE email LIKE 'kept%'`);
      expect(people).toHaveLength(3);
      for (const { id, ...person } of people) {
        expect(person).toEqual({ name: '', image: null });
        yield* answers(rows('SELECT "ipAddress", "userAgent" FROM session WHERE "userId" = ?', id), [
          { ipAddress: null, userAgent: null },
        ]);
        yield* answers(rows('SELECT "accessToken", "refreshToken", "idToken" FROM account WHERE "userId" = ?', id), [{ accessToken: null, refreshToken: null, idToken: null }]);
      }
    }),
  );

  works(
    'links one identity at a provider to one account, even when two ask at once',
    Effect.gen(function* () {
      const token = yield* identityToken('google', GOOGLE_PHONE, 'only-once');
      yield* Effect.flatMap(nativeSignIn('google', token), Account);
      const other = yield* signUp('other');
      const now = yield* Effect.map(DateTime.now, DateTime.formatIso);
      const { sql } = yield* probe;
      const { failure } = yield* sql({
        payload: {
          sql: `INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
                VALUES ('raced', 'only-once', 'google', ?, ?, ?)`,
          values: [other.id, now, now],
        },
      });
      expect(failure).toContain('UNIQUE constraint failed');
    }),
  );
});

const REDIRECT = 'http://127.0.0.1:8976/callback';

/** An agent registers, and the person lets it in on the web. It has a code, and no token yet. */
const allow = Effect.fnUntraced(function* (cookie: string, scope: string) {
  const { origin } = yield* deployed;
  const resource = `${origin}/mcp`;
  const registered = yield* post('/api/auth/oauth2/register', {
    json: {
      client_name: 'Synthetic agent',
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
  });
  expect(registered.status).toBe(201);
  const { client_id } = yield* bodyOf(Schema.Struct({ client_id: Schema.String }))(registered);

  /** The person says yes to this much, and the agent gets a code it can change for tokens. */
  const agree = Effect.fnUntraced(function* (scopes: string) {
    const verifier = Str.repeat('v', 64);
    const challenge = yield* Effect.promise(() => crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const query = new URLSearchParams({
      response_type: 'code',
      client_id,
      redirect_uri: REDIRECT,
      scope: scopes,
      state: 'synthetic-state',
      code_challenge: base64url(challenge),
      code_challenge_method: 'S256',
      resource,
    });
    const authorize = yield* send('GET', `/api/auth/oauth2/authorize?${query.toString()}`, { headers: { cookie } });
    const page = new URL(authorize.headers.location ?? '');
    expect(`${page.origin}${page.pathname}`).toBe(`${WEB}/consent`);
    const agreed = yield* post('/api/auth/oauth2/consent', {
      headers: { cookie, origin: WEB },
      json: { accept: true, oauth_query: Str.slice(page.search, 1) },
    });
    const { url } = yield* Next(agreed);
    const exchange = token({
      grant_type: 'authorization_code',
      code: new URL(url).searchParams.get('code') ?? '',
      redirect_uri: REDIRECT,
      client_id,
      code_verifier: verifier,
      resource,
    });
    return { exchange };
  });
  const refreshWith = (refresh_token: string) =>
    token({ grant_type: 'refresh_token', refresh_token, client_id, resource });
  const { exchange } = yield* agree(scope);
  return { clientId: client_id, exchange, agree, refreshWith };
});

/** Asks for tokens, whatever the answer. */
const token = (form: Readonly<Record<string, string>>) =>
  post('/api/auth/oauth2/token', { json: undefined, form });

const Tokens = bodyOf(Schema.Struct({ access_token: Schema.String, refresh_token: Schema.String }));

/** The whole of it: the agent holds its tokens. */
const connect = Effect.fnUntraced(function* (cookie: string, scope: string) {
  const { clientId, exchange, refreshWith } = yield* allow(cookie, scope);
  const exchanged = yield* exchange;
  expect(exchanged.status).toBe(200);
  const tokens = yield* Tokens(exchanged);
  return { clientId, token: tokens.access_token, refresh: refreshWith(tokens.refresh_token) };
});

describe('a connected agent', () => {
  works(
    'opens what it was allowed, never the journal itself, and nothing once it is sent away',
    Effect.gen(function* () {
      const eve = yield* signUp('eve', { origin: WEB });
      const agent = yield* connect(eve.cookie, 'meals:read body:read offline_access');
      const { agents, disconnect, grant } = yield* probe;

      const opened = { personId: eve.id, clientId: agent.clientId, scopes: ['meals:read', 'body:read'] };
      yield* answers(grant({ params: { token: agent.token } }), opened);
      yield* answers(grant({ params: { token: 'never-issued' } }), null);
      yield* answers(grant({ params: { token: eve.token } }), null);
      yield* answers(opens(eve.id, bearer(agent.token)), CLOSED);

      const listed = yield* agents({ params: { person: eve.id } });
      expect(listed).toMatchObject([{ clientId: agent.clientId, name: 'Synthetic agent', uri: null, scopes: opened.scopes }]);

      const stranger = yield* signUp('stranger');
      yield* answers(disconnect({ params: { person: stranger.id, clientId: agent.clientId } }), false);
      yield* answers(grant({ params: { token: agent.token } }), opened);

      yield* answers(disconnect({ params: { person: eve.id, clientId: agent.clientId } }), true);
      yield* answers(grant({ params: { token: agent.token } }), null);
      yield* answers(agents({ params: { person: eve.id } }), []);
      const refreshed = yield* agent.refresh;
      expect(refreshed.status).toBe(400);
      yield* answers(disconnect({ params: { person: eve.id, clientId: agent.clientId } }), false);
    }),
  );

  works(
    'opens nothing with a code it held back until it was sent away, nor by refreshing',
    Effect.gen(function* () {
      const liv = yield* signUp('liv', { origin: WEB });
      const agent = yield* allow(liv.cookie, 'meals:read meals:write offline_access');
      const { agents, disconnect, grant } = yield* probe;
      yield* answers(disconnect({ params: { person: liv.id, clientId: agent.clientId } }), true);

      const late = yield* Effect.flatMap(agent.exchange, Tokens);
      yield* answers(grant({ params: { token: late.access_token } }), null);
      const again = yield* Effect.flatMap(agent.refreshWith(late.refresh_token), Tokens);
      yield* answers(grant({ params: { token: again.access_token } }), null);
      yield* answers(agents({ params: { person: liv.id } }), []);

      // Let in again to read, it does not write with what it kept.
      yield* agent.agree('meals:read offline_access');
      const opened = { personId: liv.id, clientId: agent.clientId, scopes: ['meals:read'] };
      yield* answers(grant({ params: { token: again.access_token } }), opened);
    }),
  );

  works(
    'cannot ask without proving it is the one that gets the answer',
    Effect.gen(function* () {
      const { origin } = yield* deployed;
      const zed = yield* signUp('zed', { origin: WEB });
      // One that says it can keep a secret may be let off by Better Auth, not here.
      const registered = yield* post('/api/auth/oauth2/register', {
        json: { client_name: 'Synthetic agent', redirect_uris: [REDIRECT], response_types: ['code'] },
      });
      expect(registered.status).toBe(201);
      const { client_id } = yield* bodyOf(Schema.Struct({ client_id: Schema.String }))(registered);
      const query = new URLSearchParams({
        response_type: 'code',
        client_id,
        redirect_uri: REDIRECT,
        scope: 'meals:read',
        state: 'synthetic-state',
        resource: `${origin}/mcp`,
      });
      const refused = yield* send('GET', `/api/auth/oauth2/authorize?${query.toString()}`, {
        headers: { cookie: zed.cookie },
      });
      const back = new URL(refused.headers.location ?? '');
      expect(back.searchParams.get('error')).toBe('invalid_request');
      expect(back.searchParams.get('error_description')).toContain('pkce');
    }),
  );

  works(
    'loses its access when the token is revoked, runs out, or was for somewhere else',
    Effect.gen(function* () {
      const ivy = yield* signUp('ivy', { origin: WEB });
      const { grant } = yield* probe;
      const past = '2020-01-01T00:00:00.000Z';
      for (const change of [`"expiresAt" = '${past}'`, `revoked = '${past}'`, `resources = '["${WEB}"]'`, 'resources = NULL']) {
        const agent = yield* connect(ivy.cookie, 'meals:read offline_access');
        yield* answers(grant({ params: { token: agent.token } }), {
          personId: ivy.id,
          clientId: agent.clientId,
          scopes: ['meals:read'],
        });
        yield* rows(`UPDATE "oauthAccessToken" SET ${change} WHERE "clientId" = ?`, agent.clientId);
        yield* answers(grant({ params: { token: agent.token } }), null);
      }
    }),
  );

  works(
    'finds no endpoint that edits a consent or administers agents',
    Effect.gen(function* () {
      for (const path of ['oauth2/delete-consent', 'oauth2/update-consent', 'admin/oauth2/create-client']) {
        const response = yield* post(`/api/auth/${path}`, { headers: { origin: WEB } });
        expect(response.status).toBe(404);
      }
    }),
  );
});

describe('an account', () => {
  works(
    'says how its person signs in, and takes everything with it when it goes',
    Effect.gen(function* () {
      const uma = yield* signUp('uma', { origin: WEB });
      const agent = yield* connect(uma.cookie, 'meals:read offline_access');
      yield* rows(
        `INSERT INTO ai_spend (id, "userId", purpose, model, "inputTokens", "outputTokens", "cachedTokens",
                               "cacheWriteTokens", "costUsd", "durationMs", "createdAt")
         VALUES ('spent', ?, 'text', 'synthetic', 10, 20, 0, 0, 0.01, 900, 1)`,
        uma.id,
      );
      const { account, grant, removeAccount } = yield* probe;
      const params = { person: uma.id };
      yield* answers(account({ params }), {
        email: emailFor('uma'),
        exists: true,
        signInWays: ['credential'],
      });

      yield* removeAccount({ params });
      // The erasure may ask again: someone already gone is the outcome it wants.
      yield* removeAccount({ params });

      yield* answers(account({ params }), { email: null, exists: false, signInWays: [] });
      yield* answers(opens(uma.id, bearer(uma.token)), CLOSED);
      yield* answers(grant({ params: { token: agent.token } }), null);
      for (const table of ['session', 'account', 'oauthConsent', 'oauthAccessToken', 'oauthRefreshToken']) {
        yield* answers(rows(`SELECT id FROM "${table}" WHERE "userId" = ?`, uma.id), []);
      }
      yield* answers(rows(`SELECT "userId", "costUsd" FROM ai_spend WHERE id = 'spent'`), [
        { userId: null, costUsd: 0.01 },
      ]);

      const back = yield* signUp('uma');
      expect(back.id).not.toBe(uma.id);
    }),
  );
});

works(
  'a sign-in body larger than any sign-in is refused',
  Effect.gen(function* () {
    const response = yield* post('/api/auth/sign-in/email', {
      json: { email: emailFor('large'), password: Str.repeat('x', 70_000) },
    });
    expect(response.status).toBe(413);
  }),
);

test(
  'a preview with no web, no Google and a broken Apple key still signs people in, and connects no agent',
  Effect.gen(function* () {
    const { url } = yield* deploy(Stack, { stage: BARE_STAGE }).pipe(
      settings({
        BETTER_AUTH_SECRET: AUTH_SECRET,
        SYNTHETIC_PROVIDER_KEYS: '{}',
        APPLE_AUDIENCES: APPLE_APP,
        APPLE_WEB_SERVICE_ID: APPLE_WEB,
        APPLE_TEAM_ID: 'SYNTHTEAM1',
        APPLE_KEY_ID: 'SYNTHKEY01',
        APPLE_PRIVATE_KEY: 'synthetic',
      }),
    );
    const at = (path: string) => new URL(path, url).href;
    const signedUp = yield* post(at('/api/auth/sign-up/email'), {
      json: { email: emailFor('preview'), password: PASSWORD, name: '' },
    });
    const { user } = yield* Account(signedUp);
    const whoami = yield* send('GET', at('/api/whoami'), { headers: bearer(signedUp.headers['set-auth-token'] ?? '') });
    expect(whoami.status).toBe(200);

    const again = yield* post(at('/api/auth/sign-in/email'), {
      json: { email: emailFor('preview'), password: PASSWORD },
    });
    expect(again.status).toBe(200);
    const apple = yield* post(at('/api/auth/sign-in/social'), { json: { provider: 'apple' } });
    expect(apple.status).toBe(500);

    const google = yield* post(at('/api/auth/sign-in/social'), { json: { provider: 'google' } });
    expect(google.status).toBe(404);
    const register = yield* post(at('/api/auth/oauth2/register'));
    expect(register.status).toBe(404);
    const agents = yield* send('GET', at(`/probe/agents/${user.id}`));
    yield* answers(agents.json, []);
    const grant = yield* send('GET', at('/probe/grant/any'));
    yield* answers(grant.json, null);
  }).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer), Effect.ensuring(Effect.orDie(destroy(Stack, { stage: BARE_STAGE })))),
  { timeout: 120_000 },
);
