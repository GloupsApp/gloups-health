import { afterAll as afterAllTests, describe, expect } from 'bun:test';
import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Domain from '@alchemy.run/domain';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import * as Test from '@alchemy.run/test/Bun';
import { dayOf } from '@gloups/domain/Day/Day.id';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { monthIdOf } from '@gloups/domain/Journal/Month.id';
import { PersonId } from '@gloups/domain/Person.id';
import { dayKey } from '@gloups/domain/rules/calendar';
import { planOf } from '@gloups/domain/rules/planned';
import * as Alchemy from 'alchemy';
import { Array as Arr, Clock, ConfigProvider, Effect, Layer, Record as Rec, Schedule, Schema, type Scope, String as Str } from 'effect';
import { Cookies, FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';
// What the API answered before the rebuild, at http://localhost:3000, for the same meal: agents were built on it.
import before from './agents.before.json';
import AgentsProbe from './agents.worker.ts';
import { type Received, spansOf } from './telemetry.otlp.ts';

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
const REDIRECT = 'http://127.0.0.1:8976/callback';
const PASSWORD = 'synthetic-password-1';
const ALL = 'meals:read meals:write body:read body:write plan:read plan:write offline_access';

const providers = Layer.mergeAll(Cloudflare.providers(), DomainCloudflare.providers());
const Stack = Alchemy.Stack(
  'AgentsProbe',
  { providers, state: Alchemy.inMemoryState() },
  Effect.gen(function* () {
    const { url } = yield* AgentsProbe;
    return { url: url.as<string>() };
  }),
);
const { test, beforeAll, afterAll, deploy, destroy } = Test.make({
  providers,
  state: Alchemy.inMemoryState(),
  dev: true,
});

const configured = (env: Record<string, string>) =>
  Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env }));
const BETTER_AUTH_SECRET = 'synthetic-secret-synthetic-secret-0001';
const stack = beforeAll(
  deploy(Stack, { stage: 'pr-7' }).pipe(
    configured({
      BETTER_AUTH_SECRET,
      GLOUPS_WEB_URL: WEB,
      GLOUPS_TELEMETRY_URL: `http://127.0.0.1:${collector.port}`,
    }),
  ),
  { timeout: 180_000 },
);
/** A preview nobody told where its web is. */
const bare = beforeAll(deploy(Stack, { stage: 'pr-8' }).pipe(configured({ BETTER_AUTH_SECRET })), { timeout: 180_000 });
afterAll(destroy(Stack, { stage: 'pr-7' }));
afterAll(destroy(Stack, { stage: 'pr-8' }));

interface Call {
  readonly headers?: Readonly<Record<string, string>>;
  readonly json?: unknown;
  readonly text?: string;
  readonly form?: Readonly<Record<string, string>>;
  /** Another deployment than the usual one. */
  readonly origin?: string;
}

let callers = 0;
/** One request, whatever its status, from an address nobody has called from, its redirect handed back. */
const send = Effect.fnUntraced(function* (method: 'GET' | 'POST' | 'DELETE', path: string, call: Call = {}) {
  const { url } = yield* stack;
  callers += 1;
  const from = `203.0.${Math.floor(callers / 250)}.${callers % 250}`;
  let request = HttpClientRequest.make(method)(new URL(path, call.origin ?? url), {
    headers: { 'cf-connecting-ip': from, ...call.headers },
  });
  if (call.json !== undefined) request = HttpClientRequest.bodyJsonUnsafe(request, call.json);
  if (call.text !== undefined) request = HttpClientRequest.bodyText(request, call.text, 'application/json');
  if (call.form !== undefined) request = HttpClientRequest.bodyUrlParams(request, call.form);
  return yield* HttpClient.execute(request).pipe(
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: 'manual' }),
  );
}, Effect.provide(FetchHttpClient.layer));

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const bodyOf = HttpClientResponse.schemaBodyJson;
const Account = bodyOf(Schema.Struct({ user: Schema.Struct({ id: PersonId }) }));
const Registered = bodyOf(Schema.Struct({ client_id: Schema.String }));
const Agreed = bodyOf(Schema.Struct({ url: Schema.String }));
const Tokens = bodyOf(Schema.Struct({ access_token: Schema.String, refresh_token: Schema.optionalKey(Schema.String) }));

/** Someone new, with the session of their app and the cookie of their browser. */
const signUp = Effect.fnUntraced(function* (label: string) {
  const json = { email: `${label}@example.test`, password: PASSWORD, name: '' };
  const app = yield* send('POST', '/api/auth/sign-up/email', { json });
  expect(app.status).toBe(200);
  const { user } = yield* Account(app);
  const web = yield* send('POST', '/api/auth/sign-in/email', { headers: { origin: WEB }, json });
  return {
    person: user.id,
    headers: bearer(app.headers['set-auth-token'] ?? ''),
    cookie: Cookies.toCookieHeader(web.cookies),
  };
});
type Someone = Effect.Success<ReturnType<typeof signUp>>;

/** What an agent does to get its tokens, with the person agreeing on the web in between. */
const connect = Effect.fnUntraced(function* ({ cookie }: Pick<Someone, 'cookie'>, scope: string) {
  const { url } = yield* stack;
  const resource = new URL('/mcp', url).href;
  const registered = yield* send('POST', '/api/auth/oauth2/register', {
    json: {
      client_name: 'Synthetic agent',
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
  });
  expect(registered.status).toBe(201);
  const { client_id } = yield* Registered(registered);

  const verifier = Str.repeat('v', 64);
  const digest = yield* Effect.promise(() => crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const asked = new URLSearchParams({
    response_type: 'code',
    client_id,
    redirect_uri: REDIRECT,
    scope,
    state: 'synthetic-state',
    code_challenge: Buffer.from(digest).toString('base64url'),
    code_challenge_method: 'S256',
    resource,
  });
  const authorize = yield* send('GET', `/api/auth/oauth2/authorize?${asked.toString()}`, { headers: { cookie } });
  const page = new URL(authorize.headers.location ?? '');
  expect(`${page.origin}${page.pathname}`).toBe(`${WEB}/consent`);
  const agreed = yield* send('POST', '/api/auth/oauth2/consent', {
    headers: { cookie, origin: WEB },
    json: { accept: true, oauth_query: Str.slice(1)(page.search) },
  });
  const back = new URL((yield* Agreed(agreed)).url);
  expect(back.searchParams.get('state')).toBe('synthetic-state');

  const token = (form: Readonly<Record<string, string>>) =>
    send('POST', '/api/auth/oauth2/token', { form: { ...form, client_id, resource } });
  const exchanged = yield* token({
    grant_type: 'authorization_code',
    code: back.searchParams.get('code') ?? '',
    redirect_uri: REDIRECT,
    code_verifier: verifier,
  });
  expect(exchanged.status).toBe(200);
  const tokens = yield* Tokens(exchanged);
  return {
    clientId: client_id,
    token: tokens.access_token,
    refresh: token({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token ?? '' }),
  };
});

const Answer = Schema.Struct({
  result: Schema.optionalKey(
    Schema.Struct({
      tools: Schema.optionalKey(Schema.Unknown),
      protocolVersion: Schema.optionalKey(Schema.String),
      instructions: Schema.optionalKey(Schema.String),
      isError: Schema.optionalKey(Schema.Boolean),
      structuredContent: Schema.optionalKey(Schema.Unknown),
      content: Schema.optionalKey(Schema.Struct({ text: Schema.String }).pipe(Schema.Array)),
    }),
  ),
  error: Schema.optionalKey(Schema.Struct({ code: Schema.Finite, message: Schema.String })),
});
const Meal = Schema.Struct({ id: Schema.String, title: Schema.String, eatenAt: Schema.String, mealType: Schema.String });
const Logged = Schema.Struct({ meal: Meal });
const Day = Schema.Struct({ budgetKcal: Schema.Finite, meals: Schema.Array(Meal) });

const rpc = (token: string, body: Readonly<Record<string, unknown>>, headers: Readonly<Record<string, string>> = {}) =>
  send('POST', '/mcp', {
    headers: { accept: 'application/json, text/event-stream', ...bearer(token), ...headers },
    json: { jsonrpc: '2.0', ...body },
  });

/** One MCP session, as an agent opens it. */
const open = Effect.fnUntraced(function* (token: string, protocolVersion = '2025-11-25') {
  const opened = yield* rpc(token, {
    id: 1,
    method: 'initialize',
    params: { protocolVersion, capabilities: {}, clientInfo: { name: 'synthetic', version: '0' } },
  });
  expect(opened.status).toBe(200);
  const { result: greeting } = yield* bodyOf(Answer)(opened);
  const headers = {
    'mcp-protocol-version': protocolVersion,
    'mcp-session-id': opened.headers['mcp-session-id'] ?? '',
  };
  yield* rpc(token, { method: 'notifications/initialized' }, headers);

  const ask = (method: string, params: Readonly<Record<string, unknown>> = {}) =>
    rpc(token, { id: 2, method, params }, headers).pipe(Effect.flatMap(bodyOf(Answer)));
  const call = (name: string, args: Readonly<Record<string, unknown>>) =>
    Effect.map(ask('tools/call', { name, arguments: args }), ({ result }) => result);
  /** What a tool answers when it did what it was asked. */
  const does = <A>(answer: Schema.Codec<A, unknown>) =>
    Effect.fnUntraced(function* (name: string, args: Readonly<Record<string, unknown>>) {
      const result = yield* call(name, args);
      expect(result).toMatchObject({ isError: false });
      return yield* Schema.decodeUnknownEffect(answer)(result?.structuredContent);
    });
  return {
    greeting,
    ask,
    call,
    logMeal: (args: Readonly<Record<string, unknown>>) =>
      Effect.map(does(Logged)('log_meal', { items: EGGS, ...args }), ({ meal }) => meal),
    getDay: (date: string) => does(Day)('get_day', { date }),
  };
});

/** The session of an agent this person let in that far. */
const openAs = (someone: Pick<Someone, 'cookie'>, scope = ALL) =>
  Effect.flatMap(connect(someone, scope), ({ token }) => open(token));

const EGGS = [
  { name: 'Egg', quantity: 2, unit: 'egg', grams: 100, kcal: 143, proteinG: 12.6, carbG: 0.7, fatG: 9.5 },
];

const PROFILE = {
  sex: 'female',
  birthYear: 1990,
  heightCm: 170,
  weightKg: 70,
  activityLevel: 'light',
  goal: 'maintain',
  rateKgPerWeek: 0,
  targetWeightKg: null,
  timeZone: 'Europe/Paris',
  expecting: false,
  skippedMoments: [],
} as const;

const phone = Effect.gen(function* () {
  const { url } = yield* stack;
  return yield* GloupsApi.client.pipe(Effect.provide(Domain.protocolHttp(new URL('/api', url).href)));
}).pipe(Effect.provide(FetchHttpClient.layer));

/** What a view or a collector shows comes a moment later. */
const eventually = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  check.pipe(Effect.sandbox, Effect.retry(Schedule.spaced('100 millis').pipe(Schedule.upTo({ times: 100 }))));

const gives = <A, E, R>(answer: Effect.Effect<A, E, R>, expected: unknown) =>
  Effect.map(answer, (given) => expect<unknown>(given).toEqual(expected));
const givesAlso = <A, E, R>(answer: Effect.Effect<A, E, R>, expected: Record<string, unknown>) =>
  Effect.map(answer, (given) => expect<unknown>(given).toMatchObject(expected));
const statusOf = <E, R>(answer: Effect.Effect<HttpClientResponse.HttpClientResponse, E, R>) =>
  Effect.map(answer, ({ status }) => status);

/**
 * What the first agents let in are answered, four at once: they wake the
 * server, which serves everyone after them. They may do little and name a
 * session, whose opening leaves no trace. None of that may stay behind, or the
 * tests below would fail.
 */
const woken = beforeAll(
  Effect.gen(function* () {
    const { token } = yield* Effect.flatMap(signUp('first'), (someone) => connect(someone, 'meals:read'));
    const headers = { 'mcp-protocol-version': '2025-11-25', 'mcp-session-id': 'opened-elsewhere' };
    const list = (id: number) => statusOf(rpc(token, { id, method: 'tools/list' }, headers));
    return yield* Effect.forEach([1, 2, 3, 4], list, { concurrency: 'unbounded' });
  }),
  { timeout: 60_000 },
);

const run = <A, E>(name: string, effect: () => Effect.Effect<A, E, Scope.Scope>) =>
  test(name, Effect.andThen(woken, Effect.suspend(effect)).pipe(Effect.scoped), { timeout: 60_000 });

describe('an agent finding its way in', () => {
  run('reads what the API told it before the rebuild, to the byte', () =>
    Effect.gen(function* () {
      const { url } = yield* stack;
      const { origin } = new URL(url);
      const said = {
        '/.well-known/oauth-authorization-server': before.server,
        '/.well-known/oauth-authorization-server/api/auth': before.server,
        '/.well-known/oauth-protected-resource': before.resource,
        '/.well-known/oauth-protected-resource/mcp': before.resource,
      };
      for (const [path, text] of Rec.toEntries(said)) {
        const found = yield* send('GET', path);
        yield* gives(found.text, Str.replaceAll(text, 'http://localhost:3000', origin));
      }
    }),
  );

  run('is shown the way when it holds no live grant, the token of the app itself included', () =>
    Effect.gen(function* () {
      const { url } = yield* stack;
      const { origin } = new URL(url);
      const { headers } = yield* signUp('way');
      const metadata = `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`;
      const bad = `Bearer error="invalid_token", ${metadata}`;
      const sent: readonly (readonly [Readonly<Record<string, string>>, string])[] = [
        [{}, `Bearer ${metadata}`],
        [{ authorization: 'Basic c3ludGhldGlj' }, `Bearer ${metadata}`],
        [bearer('never-issued'), bad],
        [headers, bad],
      ];
      for (const [headers, challenge] of sent) {
        const refused = yield* send('POST', '/mcp', { headers, text: '{}' });
        expect(refused.status).toBe(401);
        expect(refused.headers['www-authenticate']).toBe(challenge);
        yield* gives(refused.json, { error: 'invalid_token' });
      }
    }),
  );

  run('finds nothing where nobody could let it in', () =>
    Effect.gen(function* () {
      const { url } = yield* bare;
      const answer = yield* send('POST', '/mcp', { origin: url, headers: bearer('any'), text: '{}' });
      expect(answer.status).toBe(404);
    }),
  );
});

describe('a connected agent', () => {
  run('is answered when it asks several things at once of an API no agent has woken', () =>
    gives(woken, [200, 200, 200, 200]),
  );

  run('finds the tools it was built on, whichever protocol it speaks', () =>
    Effect.gen(function* () {
      const { token } = yield* Effect.flatMap(signUp('tools'), (someone) => connect(someone, 'meals:read'));
      for (const version of ['2025-11-25', '2025-06-18']) {
        const mcp = yield* open(token, version);
        expect(mcp.greeting).toMatchObject({
          protocolVersion: version,
          instructions: expect.stringContaining('Never guess a weight.'),
        });
        const { result } = yield* mcp.ask('tools/list');
        expect(result?.tools).toEqual(before.tools);
      }
    }),
  );

  run('is answered wherever its request lands, though only one place opened its session', () =>
    Effect.gen(function* () {
      const { token } = yield* Effect.flatMap(signUp('elsewhere'), (someone) => connect(someone, ALL));
      // Cloudflare sends a request to any of its isolates: this one never heard of the session.
      const elsewhere = (protocolVersion: string) => ({
        'mcp-protocol-version': protocolVersion,
        'mcp-session-id': `opened-elsewhere-${protocolVersion}`,
      });
      for (const version of ['2025-11-25', '2025-06-18']) {
        const headers = elsewhere(version);
        const ready = yield* rpc(token, { method: 'notifications/initialized' }, headers);
        expect(ready.status).toBe(202);
        const listed = yield* rpc(token, { id: 2, method: 'tools/list' }, headers);
        expect([listed.status, listed.headers['mcp-protocol-version']]).toEqual([200, version]);
        yield* givesAlso(bodyOf(Answer)(listed), { result: { tools: before.tools } });
        const params = { name: 'log_meal', arguments: { items: EGGS, eatenAt: '2026-11-09T12:30:00Z' } };
        const logged = yield* rpc(token, { id: 3, method: 'tools/call', params }, headers);
        yield* givesAlso(bodyOf(Answer)(logged), { result: { isError: false } });
      }
      const unknown = yield* rpc(token, { id: 2, method: 'tools/list' }, elsewhere('2020-01-01'));
      expect(unknown.status).toBe(400);
    }),
  );

  run('logs a meal and reads the day, in the words it had before', () =>
    Effect.gen(function* () {
      const mcp = yield* Effect.flatMap(signUp('journal'), openAs);
      // Only the names differ: the journal gives its own.
      const named = (meal: typeof before.meal) => ({
        ...meal,
        id: expect.any(String),
        items: Arr.map(meal.items, (item) => ({ ...item, id: expect.any(String) })),
      });

      const logged = yield* mcp.call('log_meal', { title: 'T', items: EGGS, eatenAt: '2026-11-09T12:30:00+01:00' });
      expect(logged).toMatchObject({ isError: false, structuredContent: { meal: named(before.meal) } });
      const day = yield* mcp.call('get_day', { date: '2026-11-09' });
      expect(day).toMatchObject({ isError: false });
      // But the watch, and how the target is worked out: no permission names them.
      expect(day?.structuredContent).toEqual({ ...before.day, restingKcal: 0, recentActivity: [], meals: Arr.map(before.day.meals, named) });
      // A day nothing was written on is a day all the same.
      yield* givesAlso(mcp.getDay('2020-02-29'), { meals: [] });
    }),
  );

  run('says when as the person does, or now, and calls a meal by its first food', () =>
    Effect.gen(function* () {
      const { person, headers, cookie } = yield* signUp('clock');
      const api = yield* phone;
      yield* api.SaveProfile({ person, profile: { ...PROFILE, timeZone: 'Pacific/Auckland' } }, { headers });
      const mcp = yield* openAs({ cookie });

      // Late in the evening in Paris, and the next morning there.
      const meal = yield* mcp.logMeal({ eatenAt: '2026-11-09T21:30:00Z' });
      expect(meal).toMatchObject({ title: 'Egg', mealType: 'breakfast', eatenAt: '2026-11-09T21:30:00.000Z' });
      yield* givesAlso(mcp.getDay('2026-11-10'), { meals: [meal] });

      const start = yield* Clock.currentTimeMillis;
      const now = yield* mcp.logMeal({ mealType: 'snack' });
      const at = Date.parse(now.eatenAt);
      expect(at).toBeGreaterThanOrEqual(start - 1_000);
      expect(now.mealType).toBe('snack');
      yield* givesAlso(mcp.getDay(dayKey(at, 'Pacific/Auckland')), { meals: [now] });
    }),
  );

  run('records a weight the day is worked out from at once', () =>
    Effect.gen(function* () {
      const { person, headers, cookie } = yield* signUp('scale');
      const api = yield* phone;
      yield* api.SaveProfile({ person, profile: PROFILE }, { headers, consistency: 'strong' });
      const mcp = yield* openAs({ cookie });
      const today = yield* Effect.map(Clock.currentTimeMillis, dayKey(PROFILE.timeZone));

      const { budgetKcal } = yield* mcp.getDay(today);
      const recorded = yield* mcp.call('record_weight', { kg: 95.5 });
      expect(recorded).toMatchObject({ isError: false, structuredContent: { recorded: true } });
      const after = yield* mcp.getDay(today);
      expect(after.budgetKcal).toBeGreaterThan(budgetKcal);

      yield* mcp.call('record_weight', { kg: 80, measuredAt: '2026-11-09T07:30:00+01:00' });
      const body = yield* api.BodySheet.get(person, { headers });
      expect(body?.weighIns).toContainEqual({ at: Date.UTC(2026, 10, 9, 6, 30), kg: 80, source: 'manual' });
    }),
  );

  run('does only what the person allowed', () =>
    Effect.gen(function* () {
      const someone = yield* signUp('scopes');
      const refusal = (scope: string) => ({
        isError: true,
        content: [
          {
            text: `{"reason":"scope_missing","message":"This connection was not allowed ${scope}. Ask the person to reconnect Gloups and allow it."}`,
          },
        ],
      });
      const reader = yield* openAs(someone, 'meals:read');
      yield* givesAlso(reader.call('record_weight', { kg: 72.4 }), refusal('body:write'));
      yield* givesAlso(reader.call('log_meal', { items: EGGS, eatenAt: '2026-11-09T12:30:00Z' }), refusal('meals:write'));
      yield* givesAlso(reader.getDay('2026-11-09'), { meals: [] });

      const writer = yield* openAs(someone, 'meals:write');
      yield* givesAlso(writer.call('get_day', { date: '2026-11-09' }), refusal('meals:read'));
      const meal = yield* writer.logMeal({ eatenAt: '2026-11-09T12:30:00Z' });
      yield* givesAlso(reader.getDay('2026-11-09'), { meals: [meal] });
    }),
  );

  run('reads of a day only what the person allowed', () =>
    Effect.gen(function* () {
      const someone = yield* signUp('reads');
      const { headers, person } = someone;
      const api = yield* phone;
      const date = yield* Effect.map(Clock.currentTimeMillis, dayKey(PROFILE.timeZone));
      const day = dayOf(person, date);
      const now = { headers, consistency: 'strong' } as const;
      yield* api.SaveProfile({ person, profile: PROFILE }, now);
      yield* api.SyncHealth({ person, activity: [{ date, activeKcal: 1500, steps: 5000 }], weights: [] }, now);
      yield* api.PlanMeal({ day, mealType: 'dinner', plan: planOf({ title: 'Leek soup', totalKcal: 400 }) }, now);
      yield* api.NoteHunger({ day, level: 'hungry' }, now);
      yield* api.NoteFast({ day, mealType: 'breakfast', fasted: true }, now);

      const nothingElse = {
        planned: [], plannedKcal: 0, hunger: null, fasted: [], steps: 0, activeKcal: 0, activeDoneKcal: 0, recentActivity: [],
        adjustment: null,
      };
      const reader = yield* openAs(someone, 'meals:read');
      yield* givesAlso(reader.call('get_day', { date }), { isError: false, structuredContent: nothingElse });
      const planner = yield* openAs(someone, 'meals:read plan:read');
      yield* givesAlso(planner.call('get_day', { date }), {
        structuredContent: { ...nothingElse, planned: [{ title: 'Leek soup' }], plannedKcal: 400 },
      });
    }),
  );

  run('is told what it got wrong', () =>
    Effect.gen(function* () {
      const mcp = yield* Effect.flatMap(signUp('wrong'), openAs);
      const wrong: readonly (readonly [string, Readonly<Record<string, unknown>>, string])[] = [
        ['get_day', { date: '2026-02-30' }, 'invalid_date'],
        ['record_weight', { kg: 5 }, 'Expected a value between 20 and 400'],
        ['record_weight', { kg: 72, measuredAt: 'yesterday' }, 'expected an ISO 8601 date and time'],
        ['record_weight', { kg: 72, measuredAt: '1950-01-01T00:00:00Z' }, 'expected a time between 1970 and 2100'],
        ['log_meal', { items: [] }, 'items'],
        ['log_meal', { items: EGGS, requestId: 'short' }, 'requestId'],
      ];
      for (const [name, args, why] of wrong) {
        const result = yield* mcp.call(name, args);
        expect(result).toMatchObject({ isError: true, content: [{ text: expect.stringContaining(why) }] });
      }
      const { error } = yield* mcp.ask('tools/call', { name: 'erase_account', arguments: {} });
      expect(error?.message).toBe("Tool 'erase_account' not found");
    }),
  );

  run('logs foods as big as a food can be, and is told why no bigger', () =>
    Effect.gen(function* () {
      const someone = yield* signUp('big');
      const mcp = yield* openAs(someone);
      const most = { kcal: 100_000, proteinG: 100_000, carbG: 100_000, fatG: 100_000, fiberG: 100_000, alcoholG: 100_000 };
      const foods = (figures: object) => Arr.replicate({ ...EGGS[0], ...figures }, 20);
      const at = { eatenAt: '2026-11-09T12:30:00Z' };
      for (const more of [{ fatG: 1e308 }, { kcal: 100_001 }, { grams: 100_001 }, { quantity: 100_001 }]) {
        const refused = yield* mcp.call('log_meal', { ...at, items: foods({ ...most, ...more }) });
        expect(refused).toMatchObject({
          isError: true,
          content: [
            {
              text: '{"reason":"invalid_input","message":"A food holds at most 100000 of each figure: its quantity, grams, calories and macros. Check the numbers and send the meal again."}',
            },
          ],
        });
      }
      const meal = yield* mcp.logMeal({ ...at, title: 'Biggest', items: foods(most) });
      yield* givesAlso(mcp.getDay('2026-11-09'), { meals: [meal] });

      // The month goes on, and so does all that reads it.
      const api = yield* phone;
      const { headers, person } = someone;
      yield* eventually(
        givesAlso(api.MonthBook.get(monthIdOf(person, '2026-11'), { headers }), {
          days: [{ date: '2026-11-09', meals: [{ id: meal.id, totalKcal: 2_000_000 }] }],
        }),
      );
      yield* givesAlso(api.ExportMonth({ month: '2026-11' }, { headers }), { meals: [{ title: 'Biggest' }] });
    }),
  );

  run('logs a meal once however often it asks, even after the person moved it', () =>
    Effect.gen(function* () {
      const someone = yield* signUp('again');
      const { headers, person } = someone;
      const { token } = yield* connect(someone, ALL);
      const mcp = yield* open(token);
      const request = { title: 'Lunch', eatenAt: '2026-11-09T12:30:00Z', requestId: 'conversation/1.meal/2' };

      const twins = yield* Effect.all([mcp.logMeal(request), mcp.logMeal(request)], { concurrency: 2 });
      const [meal] = twins;
      expect(twins).toEqual([meal, meal]);
      // It names lines and photos, where a slash or a dot would mean something else.
      expect(meal.id).toMatch(/^[\w-]{1,64}$/u);

      // Sent again without its time, and in other words.
      yield* eventually(
        Effect.gen(function* () {
          const api = yield* phone;
          const habits = yield* api.Habits.get(person, { headers });
          expect(Arr.map(habits?.meals ?? [], ({ id }) => id)).toEqual([meal.id]);
        }),
      );
      yield* gives(mcp.logMeal({ title: 'Dinner', requestId: request.requestId }), meal);

      const api = yield* phone;
      const eatenAt = Date.UTC(2026, 10, 8, 12);
      yield* api.MoveMeal(
        { from: dayOf(person, '2026-11-09'), to: dayOf(person, '2026-11-08'), mealId: meal.id, eatenAt, mealType: 'lunch' },
        { headers, consistency: 'strong' },
      );
      yield* gives(mcp.logMeal(request), { ...meal, eatenAt: '2026-11-08T12:00:00.000Z' });
      yield* givesAlso(mcp.getDay('2026-11-09'), { meals: [] });

      // Taken off the journal, it can be logged again.
      yield* api.RemoveMeal({ day: dayOf(person, '2026-11-08'), mealId: meal.id }, { headers, consistency: 'strong' });
      yield* gives(mcp.logMeal(request), meal);

      // The same request from someone else is theirs.
      const other = yield* Effect.flatMap(signUp('again-other'), openAs);
      yield* givesAlso(other.logMeal({ ...request, title: 'Mine' }), { title: 'Mine' });
      // Without one, each meal is another.
      const plain = { eatenAt: '2026-11-07T12:30:00Z' };
      const first = yield* mcp.logMeal(plain);
      const second = yield* mcp.logMeal(plain);
      expect(second.id).not.toBe(first.id);
      const { meals } = yield* mcp.getDay('2026-11-07');
      expect(meals).toHaveLength(2);
    }),
  );

  run('is refused by the journal itself', () =>
    Effect.gen(function* () {
      const someone = yield* signUp('journal-door');
      const { token } = yield* connect(someone, ALL);
      const api = yield* phone;
      const headers = bearer(token);
      const write = yield* Effect.flip(api.WeighIn({ person: someone.person, at: 1_790_000_000_000, kg: 70 }, { headers }));
      const read = yield* Effect.flip(api.BodySheet.get(someone.person, { headers }));
      expect([write._tag, read._tag]).toEqual(['Unauthorized', 'Unauthorized']);
      yield* gives(statusOf(send('GET', '/api/me/agents', { headers })), 401);
    }),
  );

  run('goes on with a fresh token, and with none once it is sent away', () =>
    Effect.gen(function* () {
      const someone = yield* signUp('gone');
      const agent = yield* connect(someone, ALL);
      const mcp = yield* open(agent.token);
      const fresh = yield* Effect.flatMap(agent.refresh, Tokens);
      const later = yield* open(fresh.access_token);
      const meal = yield* later.logMeal({ eatenAt: '2026-11-09T12:30:00Z' });
      yield* givesAlso(mcp.getDay('2026-11-09'), { meals: [meal] });

      const sent = yield* send('DELETE', `/api/me/agents/${agent.clientId}`, { headers: someone.headers });
      expect(sent.status).toBe(204);
      for (const token of [agent.token, fresh.access_token]) {
        yield* gives(statusOf(rpc(token, { id: 3, method: 'tools/list' })), 401);
      }
      yield* gives(statusOf(agent.refresh), 400);
    }),
  );

  run('is asked to wait after sixty requests in a minute, all its person lets in together', () =>
    Effect.gen(function* () {
      const someone = yield* signUp('busy');
      const [first, second] = yield* Effect.all([connect(someone, ALL), connect(someone, ALL)], { concurrency: 1 });
      const list = (token: string) => statusOf(rpc(token, { id: 3, method: 'tools/list' }));
      const sixty = yield* Effect.forEach(Arr.makeBy(60, (index) => index), () => list(first.token), { concurrency: 6 });
      expect(sixty).not.toContain(429);
      const refused = yield* rpc(second.token, { id: 3, method: 'tools/list' });
      expect(refused.status).toBe(429);
      yield* givesAlso(refused.json, { error: 'too_many_requests' });
      const other = yield* Effect.flatMap(signUp('busy-other'), (one) => connect(one, ALL));
      const passed = yield* list(other.token);
      expect(passed).not.toBe(429);
    }),
  );

  run('is not listened to for longer than a meal takes', () =>
    Effect.gen(function* () {
      const { token } = yield* Effect.flatMap(signUp('long'), (someone) => connect(someone, ALL));
      const mcp = yield* open(token);
      const accents = Arr.makeBy(20, () => ({ ...EGGS[0], name: Str.repeat('é', 80), unit: Str.repeat('é', 24) }));
      yield* mcp.logMeal({ items: accents, eatenAt: '2026-11-09T12:30:00Z' });
      const long = yield* rpc(token, { id: 3, method: 'tools/list', params: { more: Str.repeat('x', 70_000) } });
      yield* givesAlso(bodyOf(Answer)(long), { error: { message: 'Parse error' } });
    }),
  );

  run('leaves one trace a call, down to the day it writes on', () =>
    Effect.gen(function* () {
      const mcp = yield* Effect.flatMap(signUp('traced'), openAs);
      yield* mcp.logMeal({ eatenAt: '2026-11-09T12:30:00Z' });
      yield* mcp.logMeal({ eatenAt: '2026-11-09T13:30:00Z' });
      yield* eventually(
        Effect.sync(() => {
          const spans = spansOf(received);
          const roots = Arr.filter(spans, ({ name, parentSpanId }) => name === 'POST' && parentSpanId === undefined);
          const calls = Arr.filter(spans, ({ name }) => name === 'tools/call log_meal');
          const written = Arr.filter(spans, ({ name }) => name === 'Domain.decide Day.LogMeal');
          expect(written.length).toBeGreaterThanOrEqual(2);
          expect(new Set(Arr.map(written, ({ traceId }) => traceId)).size).toBe(written.length);
          for (const { traceId } of written) {
            expect(Arr.filter(calls, (one) => one.traceId === traceId)).toHaveLength(1);
            expect(Arr.filter(roots, (one) => one.traceId === traceId)).toHaveLength(1);
          }
        }),
      );
    }),
  );
});
