import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { eq, like } from 'drizzle-orm';
import { Array as Arr, Effect, Option, String as Str } from 'effect';
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';
import * as tables from '../src/db/schema';
import { fromJson } from '../src/shared/domain/json';
import { SYNTHETIC_PASSWORD, emailFor, signIn } from './sign-in';
import { makeTestApi, testEffect, type TestApi } from './test-api';

const WEB = 'http://localhost:3001';
const REDIRECT = 'http://127.0.0.1:8976/callback';
const ALL = 'meals:read meals:write body:read body:write plan:read plan:write offline_access';

const base64url = (bytes: ArrayBuffer | Uint8Array) => Buffer.from(bytes as ArrayBuffer).toString('base64url');

/** What a test sends: a method, headers and at most one body, as `fetch` would take them. */
interface Call {
  readonly method?: 'GET' | 'POST' | 'DELETE' | 'OPTIONS';
  readonly headers?: Readonly<Record<string, string>>;
  /** Sent as `application/json`. */
  readonly json?: unknown;
  /** Sent as is, under `contentType`, or as plain text. */
  readonly text?: string;
  readonly contentType?: string;
  /** Sent as `application/x-www-form-urlencoded`. */
  readonly form?: Readonly<Record<string, string>>;
  /** Hands back a redirect instead of following it. */
  readonly manual?: boolean;
}

/** One request to the API through the `HttpClient`, whatever its status. */
const send = Effect.fnUntraced(function* (url: string | URL, call: Call = {}) {
  let request = HttpClientRequest.make(call.method ?? 'GET')(url, { headers: call.headers ?? {} });
  if (call.json !== undefined) request = HttpClientRequest.bodyJsonUnsafe(request, call.json);
  if (call.text !== undefined) request = HttpClientRequest.bodyText(request, call.text, call.contentType);
  if (call.form !== undefined) request = HttpClientRequest.bodyUrlParams(request, call.form);
  const response = HttpClient.execute(request);
  return yield* call.manual === true
    ? response.pipe(Effect.provideService(FetchHttpClient.RequestInit, { redirect: 'manual' }))
    : response;
});

/** A header as `Headers.get` reads it: `null` when the response has none. */
const header = (response: HttpClientResponse.HttpClientResponse, name: string) => response.headers[name] ?? null;

/** Each `Set-Cookie` line, as `Headers.getSetCookie` reads them. */
const setCookies = (response: HttpClientResponse.HttpClientResponse) =>
  HttpClientResponse.toWeb(response).pipe(
    Option.match({
      onNone: (): string[] => [],
      onSome: (web) => web.headers.getSetCookie(),
    }),
  );

/** The body read as JSON, untyped as `Response.json` gives it. */
const bodyOf = (response: HttpClientResponse.HttpClientResponse) => Effect.map(response.json, (body): any => body);

/** A browser's cookie jar, kept by hand. */
class Jar {
  private readonly cookies = new Map<string, string>();
  keep(response: HttpClientResponse.HttpClientResponse) {
    for (const line of setCookies(response)) {
      const [pair] = Str.split(line, ';');
      const [name, ...value] = Str.split(pair, '=');
      this.cookies.set(Str.trim(name), Arr.join(value, '='));
    }
  }
  get header() {
    return Arr.join(
      Arr.map(Arr.fromIterable(this.cookies), ([name, value]) => `${name}=${value}`),
      '; ',
    );
  }
  get size() {
    return this.cookies.size;
  }
}

describe('agents', () => {
  let app: TestApi;
  let resource: string;

  const path = (url: string) => new URL(url).pathname;
  const at = (url: string) => `${app.url}${path(url)}`;

  /** What an agent does to get a token, with a person agreeing on the web in between. */
  const connect = Effect.fnUntraced(function* (label: string, scope: string) {
    const metadata = yield* send(`${app.url}/.well-known/oauth-authorization-server/api/auth`).pipe(
      Effect.flatMap(bodyOf),
    );
    const registered = yield* send(at(metadata.registration_endpoint), {
      method: 'POST',
      json: {
        client_name: `Synthetic agent ${label}`,
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      },
    });
    expect(registered.status).toBe(201);
    const client = yield* bodyOf(registered);

    const jar = new Jar();
    const signedIn = yield* send(`${app.url}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: WEB },
      json: { email: emailFor(label), password: SYNTHETIC_PASSWORD },
    });
    expect(signedIn.status).toBe(200);
    jar.keep(signedIn);

    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const digest = yield* Effect.promise(() => crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const challenge = base64url(digest);
    const authorize = new URL(at(metadata.authorization_endpoint));
    authorize.search = new URLSearchParams({
      response_type: 'code',
      client_id: client.client_id,
      redirect_uri: REDIRECT,
      scope,
      state: 'synthetic-state',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      resource,
    }).toString();
    const sent = yield* send(authorize, { manual: true, headers: { cookie: jar.header } });
    const consentPage = new URL(sent.headers.location ?? '');
    expect(consentPage.origin).toBe(WEB);
    expect(consentPage.pathname).toBe('/consent');

    const agreed = yield* send(`${app.url}/api/auth/oauth2/consent`, {
      method: 'POST',
      headers: { origin: WEB, cookie: jar.header },
      json: { accept: true, oauth_query: Str.slice(consentPage.search, 1) },
    });
    expect(agreed.status).toBe(200);
    const back = new URL((yield* bodyOf(agreed)).url);
    expect(back.searchParams.get('state')).toBe('synthetic-state');

    const exchanged = yield* send(at(metadata.token_endpoint), {
      method: 'POST',
      form: {
        grant_type: 'authorization_code',
        code: back.searchParams.get('code') ?? '',
        redirect_uri: REDIRECT,
        client_id: client.client_id,
        code_verifier: verifier,
        resource,
      },
    });
    expect(exchanged.status).toBe(200);
    const tokens = yield* bodyOf(exchanged);
    return { clientId: client.client_id as string, tokens, metadata };
  });

  /** One MCP session, as an agent opens it. */
  const session = Effect.fnUntraced(function* (token: string) {
    let sessionId: string | null = null;
    let id = 0;
    const post = (body: unknown) =>
      send(`${app.url}/mcp`, {
        method: 'POST',
        headers: {
          accept: 'application/json, text/event-stream',
          authorization: `Bearer ${token}`,
          'mcp-protocol-version': '2025-11-25',
          ...(sessionId === null ? {} : { 'mcp-session-id': sessionId }),
        },
        json: body,
      });
    const opened = yield* post({
      jsonrpc: '2.0',
      id: ++id,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'synthetic', version: '0' } },
    });
    expect(opened.status).toBe(200);
    sessionId = header(opened, 'mcp-session-id');
    yield* post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    return {
      call: Effect.fnUntraced(function* (name: string, args: Record<string, unknown>) {
        const response = yield* post({
          jsonrpc: '2.0',
          id: ++id,
          method: 'tools/call',
          params: { name, arguments: args },
        });
        const text = yield* response.text;
        const line = Str.startsWith(text, '{')
          ? text
          : Option.match(
              Arr.findFirst(Str.split(text, '\n'), (l) => Str.startsWith(l, 'data:')),
              { onNone: () => '', onSome: (data) => Str.slice(data, 5) },
            );
        const body: any = yield* fromJson(line);
        return { status: response.status, body };
      }),
      tools: Effect.fnUntraced(function* () {
        const response = yield* post({ jsonrpc: '2.0', id: ++id, method: 'tools/list' });
        return (yield* bodyOf(response)).result.tools as { name: string; annotations: Record<string, unknown> }[];
      }),
    };
  });

  beforeAll(
    testEffect(function* () {
      app = yield* makeTestApi({ overrides: { GLOUPS_WEB_URL: WEB } });
      resource = (yield* send(`${app.url}/.well-known/oauth-protected-resource/mcp`).pipe(Effect.flatMap(bodyOf)))
        .resource;
    }),
  );

  afterAll(
    testEffect(function* () {
      yield* app?.closeEffect(
        Effect.gen(function* () {
          yield* app.db.delete(tables.oauthClient).where(like(tables.oauthClient.name, 'Synthetic agent %'));
          yield* app.db.delete(tables.user).where(like(tables.user.email, 'test-agent-%'));
        }),
      ) ?? Effect.void;
    }),
  );

  it(
    'points an agent with no token to where it can get one',
    testEffect(function* () {
      const response = yield* send(`${app.url}/mcp`, { method: 'POST', text: '{}' });

      expect(response.status).toBe(401);
      expect(header(response, 'www-authenticate')).toBe(
        'Bearer resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/mcp"',
      );
    }),
  );

  it(
    'describes the MCP endpoint without inviting proof-of-possession',
    testEffect(function* () {
      const metadata = yield* send(`${app.url}/.well-known/oauth-protected-resource/mcp`).pipe(Effect.flatMap(bodyOf));

      expect(metadata.resource).toBe('http://localhost:3000/mcp');
      expect(metadata.authorization_servers).toEqual(['http://localhost:3000/api/auth']);
      expect(metadata.dpop_signing_alg_values_supported).toBeUndefined();
    }),
  );

  it(
    'offers no OpenID scope, so an agent never learns the address someone signs in with',
    testEffect(function* () {
      const metadata = yield* send(`${app.url}/.well-known/oauth-authorization-server/api/auth`).pipe(
        Effect.flatMap(bodyOf),
      );

      expect(metadata.scopes_supported).not.toContain('openid');
      expect(metadata.scopes_supported).not.toContain('email');
      expect(metadata.code_challenge_methods_supported).toEqual(['S256']);
    }),
  );

  it(
    'lets a connected agent log a meal and read the day back',
    testEffect(function* () {
      yield* signIn(app.url, 'test-agent-logs');
      const { tokens } = yield* connect('test-agent-logs', ALL);
      const mcp = yield* session(tokens.access_token);

      const logged = yield* mcp.call('log_meal', {
        title: 'Synthetic eggs on toast',
        items: [
          { name: 'Egg', quantity: 2, unit: 'egg', grams: 100, kcal: 143, proteinG: 12.6, carbG: 0.7, fatG: 9.5 },
          {
            name: 'Sourdough',
            quantity: 1,
            unit: 'slice',
            grams: 50,
            kcal: 130,
            proteinG: 4.5,
            carbG: 25,
            fatG: 0.8,
          },
        ],
      });
      expect(logged.body.result.isError).toBe(false);
      const meal = logged.body.result.structuredContent.meal;
      expect(meal.totalKcal).toBe(273);

      const day = yield* mcp.call('get_day', { date: meal.eatenAt.slice(0, 10) });
      expect(day.body.result.isError).toBe(false);
      expect(day.body.result.structuredContent.meals.map((m: { id: string }) => m.id)).toContain(meal.id);
    }),
  );

  it(
    'answers an agent wherever its request lands, though only one place opened its session',
    testEffect(function* () {
      yield* signIn(app.url, 'test-agent-elsewhere');
      const { tokens } = yield* connect('test-agent-elsewhere', 'meals:read');
      // Cloudflare sends a request to any of its isolates: this one never heard of the session.
      const post = (version: string, message: Readonly<Record<string, unknown>>) =>
        send(`${app.url}/mcp`, {
          method: 'POST',
          headers: {
            accept: 'application/json, text/event-stream',
            authorization: `Bearer ${tokens.access_token}`,
            'mcp-protocol-version': version,
            'mcp-session-id': `opened-elsewhere-${version}`,
          },
          json: { jsonrpc: '2.0', ...message },
        });

      for (const version of ['2025-11-25', '2025-06-18']) {
        const ready = yield* post(version, { method: 'notifications/initialized' });
        expect(ready.status).toBe(202);
        const listed = yield* post(version, { id: 1, method: 'tools/list' });
        expect([listed.status, header(listed, 'mcp-protocol-version')]).toEqual([200, version]);
        const params = { name: 'get_day', arguments: { date: '2026-11-09' } };
        const called = yield* post(version, { id: 2, method: 'tools/call', params });
        expect(called.status).toBe(200);
        expect(yield* called.text).toContain('"isError":false');
      }
      const unknown = yield* post('2020-01-01', { id: 1, method: 'tools/list' });
      expect(unknown.status).toBe(400);
    }),
  );

  it(
    'marks which tools only read',
    testEffect(function* () {
      yield* signIn(app.url, 'test-agent-hints');
      const { tokens } = yield* connect('test-agent-hints', 'meals:read');
      const mcp = yield* session(tokens.access_token);
      const tools = yield* mcp.tools();

      const hint = (name: string) =>
        Option.getOrUndefined(Arr.findFirst(tools, (tool) => tool.name === name))?.annotations.readOnlyHint;
      expect(hint('get_day')).toBe(true);
      expect(hint('log_meal')).toBe(false);
    }),
  );

  it(
    'refuses a write the person did not allow',
    testEffect(function* () {
      yield* signIn(app.url, 'test-agent-reader');
      const { tokens } = yield* connect('test-agent-reader', 'meals:read');
      const mcp = yield* session(tokens.access_token);

      const refused = yield* mcp.call('record_weight', { kg: 72.4 });

      expect(refused.body.result.isError).toBe(true);
      const reason = refused.body.result.structuredContent ?? (yield* fromJson(refused.body.result.content[0].text));
      expect(reason).toMatchObject({ reason: 'scope_missing' });
    }),
  );

  it(
    'never lets the app’s own session token through the MCP endpoint',
    testEffect(function* () {
      const { body } = yield* signIn(app.url, 'test-agent-session');

      const response = yield* send(`${app.url}/mcp`, {
        method: 'POST',
        headers: { authorization: `Bearer ${body.accessToken}` },
        text: '{}',
        contentType: 'application/json',
      });

      expect(response.status).toBe(401);
    }),
  );

  it(
    'ends an agent’s access at once when the person disconnects it',
    testEffect(function* () {
      const { body } = yield* signIn(app.url, 'test-agent-gone');
      const { clientId, tokens, metadata } = yield* connect('test-agent-gone', ALL);
      yield* session(tokens.access_token);

      yield* app.db
        .select()
        .from(tables.oauthConsent)
        .where(eq(tables.oauthConsent.clientId, clientId))
        .pipe(Effect.tap((rows) => Effect.sync(() => expect(rows).toHaveLength(1))));
      const disconnected = yield* send(`${app.url}/me/agents/${clientId}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${body.accessToken}` },
      });
      expect(disconnected.status).toBe(204);

      const after = yield* send(`${app.url}/mcp`, {
        method: 'POST',
        headers: { authorization: `Bearer ${tokens.access_token}` },
        text: '{}',
        contentType: 'application/json',
      });
      expect(after.status).toBe(401);
      const refreshed = yield* send(at(metadata.token_endpoint), {
        method: 'POST',
        form: {
          grant_type: 'refresh_token',
          refresh_token: tokens.refresh_token,
          client_id: clientId,
          resource,
        },
      });
      expect(refreshed.status).toBe(400);
    }),
  );

  it(
    'withholds the consent edits that would leave tokens working, and client administration',
    testEffect(function* () {
      for (const path of [
        '/api/auth/oauth2/delete-consent',
        '/api/auth/oauth2/update-consent',
        '/api/auth/admin/oauth2/create-client',
      ]) {
        const response = yield* send(`${app.url}${path}`, {
          method: 'POST',
          headers: { origin: WEB },
          text: '{}',
          contentType: 'application/json',
        });
        expect(response.status).toBe(404);
      }
    }),
  );

  /** The web's own session: signed in from its Origin, kept in a cookie. */
  const webSession = Effect.fnUntraced(function* (label: string) {
    const jar = new Jar();
    const signedIn = yield* send(`${app.url}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: WEB },
      json: { email: emailFor(label), password: SYNTHETIC_PASSWORD },
    });
    expect(signedIn.status).toBe(200);
    jar.keep(signedIn);
    return jar;
  });

  it(
    'lets the web list and disconnect agents with its cookie',
    testEffect(function* () {
      yield* signIn(app.url, 'test-agent-web-list');
      const { clientId, tokens } = yield* connect('test-agent-web-list', 'meals:read');
      const jar = yield* webSession('test-agent-web-list');

      const listed = yield* send(`${app.url}/me/agents`, { headers: { origin: WEB, cookie: jar.header } });
      expect(listed.status).toBe(200);
      expect(header(listed, 'access-control-allow-origin')).toBe(WEB);
      expect(header(listed, 'access-control-allow-credentials')).toBe('true');
      expect((yield* bodyOf(listed)).agents.map((agent: { clientId: string }) => agent.clientId)).toEqual([clientId]);

      const gone = yield* send(`${app.url}/me/agents/${clientId}`, {
        method: 'DELETE',
        headers: { origin: WEB, cookie: jar.header },
      });
      expect(gone.status).toBe(204);
      const after = yield* send(`${app.url}/mcp`, {
        method: 'POST',
        headers: { authorization: `Bearer ${tokens.access_token}` },
        text: '{}',
        contentType: 'application/json',
      });
      expect(after.status).toBe(401);
    }),
  );

  it(
    'refuses the cookie from anywhere but the web',
    testEffect(function* () {
      yield* signIn(app.url, 'test-agent-web-elsewhere');
      const jar = yield* webSession('test-agent-web-elsewhere');

      const bare = yield* send(`${app.url}/me/agents`, { headers: { cookie: jar.header } });
      const elsewhere = yield* send(`${app.url}/me/agents`, {
        headers: { origin: 'https://elsewhere.example', cookie: jar.header },
      });

      expect(bare.status).toBe(401);
      expect(elsewhere.status).toBe(401);
      expect(header(elsewhere, 'access-control-allow-origin')).toBeNull();
    }),
  );

  it(
    'answers the web’s preflight, and no one else’s',
    testEffect(function* () {
      const ask = (origin: string) =>
        send(`${app.url}/me/agents/some-client`, {
          method: 'OPTIONS',
          headers: { origin, 'access-control-request-method': 'DELETE' },
        });

      const web = yield* ask(WEB);
      const elsewhere = yield* ask('https://elsewhere.example');

      expect(web.status).toBe(204);
      expect(header(web, 'access-control-allow-methods')).toContain('DELETE');
      expect(elsewhere.status).toBe(403);
    }),
  );

  it(
    'sets no cookie for the app, which signs in without an Origin',
    testEffect(function* () {
      const response = yield* send(`${app.url}/api/auth/sign-up/email`, {
        method: 'POST',
        json: { email: emailFor('test-agent-phone'), password: SYNTHETIC_PASSWORD, name: '' },
      });

      expect(response.status).toBe(200);
      expect(setCookies(response)).toEqual([]);
    }),
  );

  it(
    'keeps the web’s session in a cookie, for the web’s origin only',
    testEffect(function* () {
      const jar = new Jar();
      const response = yield* send(`${app.url}/api/auth/sign-up/email`, {
        method: 'POST',
        headers: { origin: WEB },
        json: { email: emailFor('test-agent-web'), password: SYNTHETIC_PASSWORD, name: '' },
      });
      jar.keep(response);

      expect(jar.size).toBeGreaterThan(0);
      expect(header(response, 'access-control-allow-origin')).toBe(WEB);
      expect(header(response, 'access-control-allow-credentials')).toBe('true');

      const elsewhere = yield* send(`${app.url}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { origin: 'https://elsewhere.example' },
        json: { email: emailFor('test-agent-web'), password: SYNTHETIC_PASSWORD },
      });
      expect(setCookies(elsewhere)).toEqual([]);
      expect(header(elsewhere, 'access-control-allow-origin')).toBeNull();
    }),
  );
});
