import { afterAll as afterAllTests, describe, expect } from 'bun:test';
import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Domain from '@alchemy.run/domain';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import * as Test from '@alchemy.run/test/Bun';
import { AGENT_SCOPES, OFFLINE_ACCESS } from '@gloups/contracts';
import { dayOf } from '@gloups/domain/Day/Day.id';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { PersonId } from '@gloups/domain/Person.id';
import { Throttled } from '@gloups/domain/Throttle.middleware';
import * as Alchemy from 'alchemy';
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  Layer,
  Schedule,
  Schema,
  type Scope,
  String as Str,
} from 'effect';
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';
import { GONE } from './edge.gone.ts';
import EdgeProbe from './edge.worker.ts';
import { pointsOf, type Received, spansOf, valueOf } from './telemetry.otlp.ts';

const received: Received[] = [];
const collector = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: (request) =>
    request.arrayBuffer().then((bytes) => {
      const { pathname } = new URL(request.url);
      received.push({ path: pathname, headers: request.headers, body: new Uint8Array(bytes) });
      return Response.json({});
    }),
});
afterAllTests(() => collector.stop(true));

const WEB = 'http://localhost:3901';
const STORE_SECRET = 'synthetic-store-secret';
const PASSWORD = 'synthetic-password-1';
const JPEG = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9);

const providers = Layer.mergeAll(Cloudflare.providers(), DomainCloudflare.providers());
const Stack = Alchemy.Stack(
  'EdgeProbe',
  { providers, state: Alchemy.inMemoryState() },
  Effect.gen(function* () {
    const { url } = yield* EdgeProbe;
    return { url: url.as<string>() };
  }),
);
const { test, beforeAll, afterAll, deploy, destroy } = Test.make({
  providers,
  state: Alchemy.inMemoryState(),
  dev: true,
});

const env = {
  BETTER_AUTH_SECRET: 'synthetic-secret-synthetic-secret-0001',
  GLOUPS_WEB_URL: WEB,
  GLOUPS_TELEMETRY_URL: `http://127.0.0.1:${collector.port}`,
  REVENUECAT_WEBHOOK_SECRET: STORE_SECRET,
};
const configured = (values: Record<string, string>) =>
  Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env: values }));

const stack = beforeAll(deploy(Stack, { stage: 'pr-7' }).pipe(configured(env)), { timeout: 180_000 });
/** A preview nobody told where its web is, nor the store's secret. */
const bare = beforeAll(
  deploy(Stack, { stage: 'pr-8' }).pipe(configured({ BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET })),
  { timeout: 180_000 },
);
afterAll(destroy(Stack, { stage: 'pr-7' }));
afterAll(destroy(Stack, { stage: 'pr-8' }));

const NONE: Readonly<Record<string, string>> = {};

interface Call {
  readonly headers?: Readonly<Record<string, string>>;
  readonly json?: unknown;
  readonly text?: string;
  readonly jpeg?: Uint8Array;
  readonly from?: string;
  /** Another deployment than the usual one. */
  readonly origin?: string;
}

/** What a view or a collector shows comes a moment later. */
const soon = Schedule.spaced('100 millis').pipe(Schedule.upTo({ times: 100 }));

let callers = 0;
/** An address nobody has called from yet. */
const newAddress = () => {
  callers += 1;
  return `203.0.${Math.floor(callers / 250)}.${callers % 250}`;
};

/** One request, whatever its status, from an address of its own unless told, its redirect handed back. */
const send = Effect.fnUntraced(function* (method: string, path: string, call: Call = {}) {
  const { url } = yield* stack;
  const request = HttpClientRequest.make(method as 'GET')(new URL(path, call.origin ?? url), {
    headers: { 'cf-connecting-ip': call.from ?? newAddress(), ...call.headers },
  });
  const full =
    call.jpeg !== undefined
      ? HttpClientRequest.bodyUint8Array(request, call.jpeg, 'image/jpeg')
      : call.json === undefined
      ? call.text === undefined
        ? request
        : HttpClientRequest.bodyText(request, call.text, call.headers?.['content-type'])
      : HttpClientRequest.bodyJsonUnsafe(request, call.json);
  return yield* HttpClient.execute(full).pipe(
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: 'manual' }),
  );
}, Effect.provide(FetchHttpClient.layer));

const statusOf = (method: string, path: string, call?: Call) =>
  Effect.map(send(method, path, call), ({ status }) => status);
const answerOf = (method: string, path: string, call?: Call) =>
  send(method, path, call).pipe(
    Effect.flatMap((response) => Effect.map(response.json, (body) => ({ status: response.status, body }))),
  );
/** The statuses of so many calls, one after the other. */
const inTurn = <E, R>(times: number, call: (index: number) => Effect.Effect<number, E, R>) =>
  Effect.forEach(Arr.makeBy(times, (index) => index), call, { concurrency: 1 });

const gives = <A, E, R>(answer: Effect.Effect<A, E, R>, expected: unknown) =>
  Effect.map(answer, (given) => expect<unknown>(given).toEqual(expected));
const givesAlso = <A, E, R>(answer: Effect.Effect<A, E, R>, expected: Record<string, unknown>) =>
  Effect.map(answer, (given) => expect<unknown>(given).toMatchObject(expected));

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const Account = HttpClientResponse.schemaBodyJson(Schema.Struct({ user: Schema.Struct({ id: PersonId }) }));

const signUp = Effect.fnUntraced(function* (label: string) {
  const response = yield* send('POST', '/api/auth/sign-up/email', {
    json: { email: `${label}@example.test`, password: PASSWORD, name: '' },
  });
  expect(response.status).toBe(200);
  const { user } = yield* Account(response);
  return { person: user.id, headers: bearer(response.headers['set-auth-token'] ?? '') };
});

const phone = Effect.gen(function* () {
  const { url } = yield* stack;
  return yield* GloupsApi.client.pipe(Effect.provide(Domain.protocolHttp(new URL('/api', url).href)));
}).pipe(Effect.provide(FetchHttpClient.layer));

const run = <A, E>(name: string, effect: () => Effect.Effect<A, E, Scope.Scope>) =>
  test(name, Effect.scoped(Effect.suspend(effect)), { timeout: 60_000 });

describe('the store', () => {
  const NOW = 1_790_000_000_000;
  const says = (event: Record<string, unknown>, headers: Readonly<Record<string, string>> = { authorization: STORE_SECRET }) =>
    send('POST', '/billing/webhook', { headers, json: { event } });
  const handled = (event: Record<string, unknown>) =>
    Effect.flatMap(says(event), (response) => {
      expect(response.status).toBe(200);
      return response.json;
    });
  const bought = (person: string, id: string) => ({
    id,
    type: 'INITIAL_PURCHASE',
    app_user_id: person,
    product_id: 'yearly',
    expiration_at_ms: 4_000_000_000_000,
    event_timestamp_ms: NOW,
  });
  /** The plan as the app sees it, once what the store said has reached the account's page. */
  const planOf = Effect.fnUntraced(function* (
    { person, headers }: Effect.Success<ReturnType<typeof signUp>>,
    expected: Record<string, unknown>,
  ) {
    const api = yield* phone;
    yield* api.Me.get(person, { headers }).pipe(
      Effect.map((account) => expect(account?.plan).toMatchObject(expected)),
      Effect.sandbox,
      Effect.retry(soon),
    );
  });

  run('is heard only with its secret, before anyone looks at what it says', () =>
    Effect.gen(function* () {
      for (const headers of [NONE, { authorization: 'wrong' }, { authorization: `${STORE_SECRET}0` }, { authorization: '' }]) {
        const refused = yield* says({ nothing: 'it would accept' }, headers);
        expect(refused.status).toBe(401);
      }
      const malformed = yield* says({ nothing: 'it would accept' });
      expect(malformed.status).toBe(400);
    }),
  );

  run('is never heard by a deployment that has no secret', () =>
    Effect.gen(function* () {
      const { url } = yield* bare;
      for (const headers of [NONE, { authorization: '' }, { authorization: 'undefined' }]) {
        const json = { event: bought('nobody', 'evt-bare') };
        yield* gives(statusOf('POST', '/billing/webhook', { headers, json, origin: url }), 401);
      }
    }),
  );

  run('starts a plan once, however often it says so', () =>
    Effect.gen(function* () {
      const sam = yield* signUp('store-sam');
      const event = bought(sam.person, 'evt-1');
      yield* gives(handled(event), { handled: true });
      yield* gives(handled(event), { handled: true });
      // In other words, the same event is still the one it was.
      yield* gives(handled({ ...event, expiration_at_ms: 4_100_000_000_000 }), { handled: false });
      yield* gives(handled({ ...event, id: 'evt-1-next', event_timestamp_ms: NOW + 1, product_id: 'monthly' }), {
        handled: true,
      });
      yield* planOf(sam, { paid: true, paidUntil: 4_000_000_000_000, saidAt: NOW + 1 });
    }),
  );

  run('may leave out when it spoke, and is still heard once', () =>
    Effect.gen(function* () {
      const kim = yield* signUp('store-kim');
      const { event_timestamp_ms: _when, ...event } = bought(kim.person, 'evt-untimed');
      yield* gives(handled(event), { handled: true });
      yield* gives(handled(event), { handled: false });
      yield* planOf(kim, { paid: true });
    }),
  );

  run('ends a plan, and what came late changes nothing', () =>
    Effect.gen(function* () {
      const alex = yield* signUp('store-alex');
      yield* handled(bought(alex.person, 'evt-2'));
      const ended = { ...bought(alex.person, 'evt-3'), type: 'EXPIRATION', event_timestamp_ms: NOW + 1_000 };
      yield* gives(handled(ended), { handled: true });
      const late = { ...bought(alex.person, 'evt-4'), type: 'RENEWAL', event_timestamp_ms: NOW + 500 };
      yield* gives(handled(late), { handled: false });
      yield* planOf(alex, { paid: false });
    }),
  );

  const moved = (from: readonly string[], to: readonly string[], id: string) => ({
    id,
    type: 'TRANSFER',
    transferred_from: from,
    transferred_to: to,
    event_timestamp_ms: NOW + 1_000,
  });

  run('moves a plan to the account it was restored on', () =>
    Effect.gen(function* () {
      const [old, next] = yield* Effect.all([signUp('store-old'), signUp('store-next')], { concurrency: 1 });
      yield* handled(bought(old.person, 'evt-move-1'));
      const event = moved(['$RCAnonymousID:synthetic', old.person], ['$RCAnonymousID:other', next.person], 'evt-move-2');
      yield* gives(handled(event), { handled: true });
      yield* planOf(next, { paid: true, paidUntil: 4_000_000_000_000, saidAt: NOW + 1_000 });
      yield* planOf(old, { paid: false });
      // Told again, it moves nothing back, nor twice.
      yield* handled(event);
      yield* planOf(next, { paid: true, paidUntil: 4_000_000_000_000 });
    }),
  );

  run('says until when a plan is paid when the account it left is gone', () =>
    Effect.gen(function* () {
      const [back, over] = yield* Effect.all([signUp('store-back'), signUp('store-over')], { concurrency: 1 });
      yield* gives(handled(moved(['erased'], [back.person], 'evt-gone-1')), { handled: true });
      yield* planOf(back, { paid: true, paidUntil: 4_000_000_000_000 });
      // Nothing is active any more: it unlocks nothing.
      yield* gives(handled(moved(['erased'], [over.person], 'evt-gone-2')), { handled: false });
    }),
  );

  run('may speak of nobody we know, or of nobody in particular', () =>
    Effect.gen(function* () {
      const { app_user_id: _nobody, ...unnamed } = bought('unused', 'evt-5');
      yield* gives(handled(bought('$RCAnonymousID:synthetic', 'evt-6')), { handled: false });
      yield* gives(handled(unnamed), { handled: false });
      yield* gives(handled(moved(['erased'], ['$RCAnonymousID:synthetic'], 'evt-7')), { handled: false });
    }),
  );
});

describe('sign-in', () => {
  const tries = (email: string, call: Call = {}) =>
    statusOf('POST', '/api/auth/sign-in/email', { json: { email, password: 'synthetic-wrong' }, ...call });

  run('refuses the sixth password of a minute from one address', () =>
    Effect.gen(function* () {
      const from = '198.51.100.1';
      yield* gives(inTurn(5, (index) => tries(`address-${index}@example.test`, { from })), Arr.replicate(401, 5));
      const sixth = yield* send('POST', '/api/auth/sign-in/email', {
        from,
        json: { email: 'address-6@example.test', password: 'synthetic-wrong' },
      });
      expect(sixth.status).toBe(429);
      expect(sixth.headers['retry-after']).toBe('60');
      yield* gives(tries('address-7@example.test'), 401);
    }),
  );

  run('refuses the sixth password tried on one account, wherever it comes from', () =>
    Effect.gen(function* () {
      yield* signUp('target');
      const form = (email: string) => ({
        json: undefined,
        headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
        text: `email=${encodeURIComponent(email)}&password=synthetic-wrong`,
      });
      const five: readonly number[] = yield* Effect.all(
        [
          tries('target@example.test'),
          tries('TARGET@example.test'),
          tries('target@example.test', form('target@example.test')),
          tries('target@example.test', form('Target@Example.test')),
          tries('target@example.test'),
        ],
        { concurrency: 1 },
      );
      expect(five).toEqual(Arr.replicate(401, 5));
      yield* gives(tries('target@example.test'), 429);
      yield* gives(tries('target@example.test', form('target@example.test')), 429);
      // Right or wrong: whoever guesses must not learn it.
      yield* gives(tries('target@example.test', { json: { email: 'target@example.test', password: PASSWORD } }), 429);
      yield* gives(tries('someone-else@example.test'), 401);
    }),
  );

  run('counts bodies nobody can read as tries at one account', () =>
    Effect.gen(function* () {
      const unread = { json: undefined, headers: { 'content-type': 'application/json' }, text: '{"email":' };
      yield* gives(inTurn(6, () => tries('', unread)), [...Arr.replicate(400, 5), 429]);
    }),
  );

  run('counts a whole network of IPv6 addresses as one', () =>
    Effect.gen(function* () {
      const register = (from: string) => statusOf('POST', '/api/auth/oauth2/register', { from, json: {} });
      const five = yield* inTurn(5, (index) => register(`2001:db8:1:2::${index + 1}`));
      expect(five).not.toContain(429);
      yield* gives(register('2001:db8:1:2:aaaa::9'), 429);
      const neighbour = yield* register('2001:db8:1:3::1');
      expect(neighbour).not.toBe(429);
    }),
  );

  run('keeps closed what Gloups does not offer', () =>
    Effect.gen(function* () {
      const { headers } = yield* signUp('closed');
      const json = { password: PASSWORD, currentPassword: PASSWORD, newPassword: 'synthetic-password-2' };
      for (const path of [
        'oauth2/delete-consent',
        'oauth2/update-consent',
        'admin/list-users',
        // They would say whether a password is right, to whoever holds a session.
        'change-password',
        'verify-password',
      ]) {
        yield* gives(statusOf('POST', `/api/auth/${path}`, { headers, json }), 404);
      }
    }),
  );
});

describe('someone signed in', () => {
  run('keeps a photo of theirs, which nobody else reaches', () =>
    Effect.gen(function* () {
      const sam = yield* signUp('photo-sam');
      const alex = yield* signUp('photo-alex');
      const photo = (headers: Readonly<Record<string, string>>) =>
        send('PUT', '/media/photos/m-1/0', { headers, jpeg: JPEG });

      const stranger = yield* photo({});
      expect(stranger.status).toBe(401);
      const kept = yield* photo(sam.headers);
      yield* gives(kept.json, { key: `${sam.person}/m-1/0.jpg` });

      const address = `/media/photo?key=${encodeURIComponent(`${sam.person}/m-1/0.jpg`)}`;
      const seen = yield* send('GET', address, { headers: sam.headers });
      yield* gives(Effect.map(seen.arrayBuffer, (bytes) => new Uint8Array(bytes)), JPEG);
      yield* gives(statusOf('GET', address, { headers: alex.headers }), 404);
      yield* gives(statusOf('GET', address), 401);
      yield* gives(statusOf('GET', address, { headers: bearer('synthetic-agent-token') }), 401);
    }),
  );

  run('keeps nothing but photos, and thirty a minute wherever they come from', () =>
    Effect.gen(function* () {
      const [sam, alex] = yield* Effect.all([signUp('photos-sam'), signUp('photos-alex')], { concurrency: 1 });
      const put = ({ headers }: typeof sam, index: number, jpeg = JPEG) =>
        statusOf('PUT', `/media/photos/m-${index}/0`, { headers, jpeg });
      yield* gives(put(sam, 0, new TextEncoder().encode('<html>not a photo</html>')), 400);
      yield* gives(inTurn(31, (index) => put(sam, index)), [...Arr.replicate(200, 30), 429]);
      yield* gives(put(alex, 0), 200);
    }),
  );

  run('sees the agents they let in, and is told when there is none to send away', () =>
    Effect.gen(function* () {
      const { headers } = yield* signUp('agents-sam');
      yield* gives(answerOf('GET', '/api/me/agents', { headers }), { status: 200, body: [] });
      yield* gives(answerOf('DELETE', '/api/me/agents/synthetic', { headers }), {
        status: 404,
        body: { _tag: 'AgentNotConnected' },
      });
      yield* gives(statusOf('GET', '/api/me/agents'), 401);
    }),
  );

  run('is asked to wait after sixty costly questions in a minute, alone', () =>
    Effect.gen(function* () {
      const [sam, alex] = yield* Effect.all([signUp('throttle-sam'), signUp('throttle-alex')], { concurrency: 1 });
      const api = yield* phone;
      const ask = (who: typeof sam, index: number) =>
        api
          .AskEstimate(
            {
              day: dayOf(who.person, '2026-12-21'),
              readingId: `r-${index}`,
              mealId: `m-${index}`,
              aim: { _tag: 'NewMeal', evidence: { _tag: 'Words', text: 'a bowl of rice', spoken: false } },
              eatenAt: 1_798_000_000_000,
              language: 'en',
            },
            { headers: who.headers },
          )
          .pipe(Effect.as('Answered'), Effect.catch((error) => Effect.succeed(error)));
      const sixty = yield* Effect.forEach(Arr.makeBy(60, (index) => index), (index) => ask(sam, index), {
        concurrency: 6,
      });
      expect(sixty).not.toContainEqual(Throttled.make());
      yield* gives(ask(sam, 60), Throttled.make());
      yield* gives(ask(alex, 0), 'Answered');
      // Each call is counted on its own.
      const me = yield* api.Me.get(sam.person, { headers: sam.headers });
      expect(me?.analyses.ids.length).toBeGreaterThan(0);
    }),
  );

  run('is asked to wait after a hundred and twenty writes of one kind in a minute, alone', () =>
    Effect.gen(function* () {
      const [sam, alex] = yield* Effect.all([signUp('writes-sam'), signUp('writes-alex')], { concurrency: 1 });
      const api = yield* phone;
      const weigh = (who: typeof sam, index: number) =>
        api
          .WeighIn({ person: who.person, at: 1_798_000_000_000 + index, kg: 72 }, { headers: who.headers })
          .pipe(Effect.as('Kept'), Effect.catch((error) => Effect.succeed(error)));
      const all = yield* Effect.forEach(Arr.makeBy(120, (index) => index), (index) => weigh(sam, index), {
        concurrency: 6,
      });
      expect(new Set(all)).toEqual(new Set(['Kept']));
      yield* gives(weigh(sam, 120), Throttled.make());
      yield* gives(weigh(alex, 0), 'Kept');
      yield* api.NoteHunger({ day: dayOf(sam.person, '2026-12-21'), level: 'ok' }, { headers: sam.headers });
    }),
  );
});

describe('anyone', () => {
  const body = {
    events: [{ name: 'screen', operation: 'day', outcome: 'success', platform: 'ios', release: '1.0.0', timestamp: '2026-12-21T12:00:00.000Z' }],
  };

  run('reports events, sixty times a minute from one address', () =>
    Effect.gen(function* () {
      const from = '198.51.100.9';
      const report = () => statusOf('POST', '/api/telemetry/mobile', { from, json: body });
      yield* gives(inTurn(61, report), [...Arr.replicate(202, 60), 429]);
      // Each address of the API counts on its own.
      yield* gives(statusOf('GET', '/catalog/image/3033710065967', { from }), 404);
    }),
  );

  run('is not listened to for longer than what they may say takes', () =>
    Effect.gen(function* () {
      const long = { ...body, more: Str.repeat('x', 70_000) };
      yield* gives(statusOf('POST', '/api/telemetry/mobile', { json: long }), 413);
      const headers = { authorization: STORE_SECRET };
      yield* gives(statusOf('POST', '/billing/webhook', { headers, json: long }), 413);
    }),
  );

  run('is sent to the policy on the website', () =>
    Effect.gen(function* () {
      const moved = yield* send('GET', '/privacy');
      expect([moved.status, moved.headers.location]).toEqual([302, 'https://gloups.app/privacy']);
    }),
  );
});

describe('an agent looking for its way in', () => {
  const server = '/.well-known/oauth-authorization-server';
  const resource = '/.well-known/oauth-protected-resource';

  run('reads it at both addresses, from any page', () =>
    Effect.gen(function* () {
      const { url } = yield* stack;
      const at = (path: string) => new URL(path, url).href;
      for (const path of [server, `${server}/api/auth`]) {
        const found = yield* send('GET', path);
        expect(found.headers['access-control-allow-origin']).toBe('*');
        yield* givesAlso(found.json, {
          issuer: at('/api/auth'),
          authorization_endpoint: at('/api/auth/oauth2/authorize'),
          token_endpoint: at('/api/auth/oauth2/token'),
          registration_endpoint: at('/api/auth/oauth2/register'),
          code_challenge_methods_supported: ['S256'],
          scopes_supported: [...AGENT_SCOPES, OFFLINE_ACCESS],
        });
      }
      for (const path of [resource, `${resource}/mcp`]) {
        const found = yield* send('GET', path);
        expect(found.headers).toMatchObject({
          'access-control-allow-origin': '*',
          'cache-control': 'public, max-age=3600',
        });
        // To the byte: agents may keep it.
        yield* gives(
          found.text,
          `{"resource":"${at('/mcp')}","authorization_servers":["${at('/api/auth')}"],"scopes_supported":["meals:read","meals:write","body:read","body:write","plan:read","plan:write"],"bearer_methods_supported":["header"],"resource_name":"Gloups"}`,
        );
      }
    }),
  );

  run('gets a plain no for a document there is not', () =>
    Effect.gen(function* () {
      yield* gives(statusOf('GET', '/.well-known/openid-configuration'), 404);
      // Nobody can say yes to an agent where there is no web to sign in on.
      const { url } = yield* bare;
      for (const path of [server, `${resource}/mcp`]) yield* gives(statusOf('GET', path, { origin: url }), 404);
    }),
  );
});

describe('an app from before the rebuild', () => {
  // Its queue drops a meal on nearly any 4xx, and keeps it on a 503.
  run('is told to come back later, so it keeps its unsent meals', () =>
    Effect.gen(function* () {
      const answers = yield* Effect.forEach(
        GONE,
        (route) => {
          const [method, path = ''] = Str.split(route, ' ');
          return send(method, path).pipe(Effect.map(({ status, headers }) => [route, status, headers['retry-after']]));
        },
        { concurrency: 4 },
      );
      expect(answers).toEqual(Arr.map(GONE, (route) => [route, 503, '3600']));
      yield* gives(answerOf('POST', '/meals', { json: {} }), {
        status: 503,
        body: { statusCode: 503, message: 'update_required' },
      });
    }),
  );
});

describe('a probe', () => {
  const routeOf = valueOf('http.route');

  run('learns when the accounts do not answer, and leaves no trace', () =>
    Effect.gen(function* () {
      yield* gives(answerOf('GET', '/healthz'), { status: 200, body: { status: 'ok' } });
      yield* send('POST', '/probe/accounts', { json: { down: true } });
      yield* gives(answerOf('GET', '/healthz'), { status: 503, body: { status: 'unavailable' } });
      yield* send('POST', '/probe/accounts', { json: { down: false } });
      yield* gives(answerOf('GET', '/healthz'), { status: 200, body: { status: 'ok' } });

      // The last of three gauges tells that the traces before it have come too.
      const gauges = () => Arr.filter(pointsOf(received), ({ name }) => name === 'gloups_api_database_ready');
      yield* Effect.suspend(() => (gauges().length < 3 ? Effect.fail('not yet') : Effect.void)).pipe(
        Effect.retry(soon),
      );
      const routes = Arr.map(
        Arr.filter(spansOf(received), ({ kind }) => kind === 2),
        ({ attributes }) => routeOf(attributes),
      );
      expect(routes).toContain('/probe/accounts');
      expect(routes).not.toContain('/healthz');
    }),
  );

  run('and nobody else gives a route a name of their own', () =>
    Effect.gen(function* () {
      yield* send('GET', '/api/auth/get-session');
      yield* send('GET', '/api/auth/synthetic-secret');
      yield* send('GET', '/synthetic-secret');
      yield* Effect.suspend(() => {
        const names = Arr.map(pointsOf(received), ({ labels }) => labels.route);
        const told = Arr.every(['/api/auth/get-session', '/api/auth/*', '/*'], (name) => Arr.contains(names, name));
        return told ? Effect.void : Effect.fail('not yet');
      }).pipe(Effect.retry(soon));
      const all = Arr.join(Arr.map(received, ({ body: bytes }) => new TextDecoder().decode(bytes)), '\n');
      expect(all).not.toContain('synthetic-secret');
    }),
  );
});
