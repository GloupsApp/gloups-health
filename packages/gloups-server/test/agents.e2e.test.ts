import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { eq, like } from 'drizzle-orm';
import { Effect } from 'effect';
import * as tables from '../src/db/schema';
import { SYNTHETIC_PASSWORD, emailFor, signInAs } from './sign-in';
import { startTestApi, type TestApi } from './test-api';

const WEB = 'http://localhost:3001';
const REDIRECT = 'http://127.0.0.1:8976/callback';
const ALL = 'meals:read meals:write body:read body:write plan:read plan:write offline_access';

const base64url = (bytes: ArrayBuffer | Uint8Array) => Buffer.from(bytes as ArrayBuffer).toString('base64url');

/** A browser's cookie jar, kept by hand. */
class Jar {
  private readonly cookies = new Map<string, string>();
  keep(response: Response) {
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const [name = '', ...value] = pair.split('=');
      this.cookies.set(name.trim(), value.join('='));
    }
  }
  get header() {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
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
  async function connect(label: string, scope: string) {
    const metadata = await (await fetch(`${app.url}/.well-known/oauth-authorization-server/api/auth`)).json();
    const registered = await fetch(at(metadata.registration_endpoint), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: `Synthetic agent ${label}`,
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      }),
    });
    expect(registered.status).toBe(201);
    const client = await registered.json();

    const jar = new Jar();
    const signedIn = await fetch(`${app.url}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB },
      body: JSON.stringify({ email: emailFor(label), password: SYNTHETIC_PASSWORD }),
    });
    expect(signedIn.status).toBe(200);
    jar.keep(signedIn);

    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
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
    const sent = await fetch(authorize, { redirect: 'manual', headers: { cookie: jar.header } });
    const consentPage = new URL(sent.headers.get('location') ?? '');
    expect(consentPage.origin).toBe(WEB);
    expect(consentPage.pathname).toBe('/consent');

    const agreed = await fetch(`${app.url}/api/auth/oauth2/consent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB, cookie: jar.header },
      body: JSON.stringify({ accept: true, oauth_query: consentPage.search.slice(1) }),
    });
    expect(agreed.status).toBe(200);
    const back = new URL((await agreed.json()).url);
    expect(back.searchParams.get('state')).toBe('synthetic-state');

    const exchanged = await fetch(at(metadata.token_endpoint), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: back.searchParams.get('code') ?? '',
        redirect_uri: REDIRECT,
        client_id: client.client_id,
        code_verifier: verifier,
        resource,
      }),
    });
    expect(exchanged.status).toBe(200);
    const tokens = await exchanged.json();
    return { clientId: client.client_id as string, tokens, metadata };
  }

  /** One MCP session, as an agent opens it. */
  async function session(token: string) {
    let sessionId: string | null = null;
    let id = 0;
    const post = (body: unknown) =>
      fetch(`${app.url}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: `Bearer ${token}`,
          'mcp-protocol-version': '2025-11-25',
          ...(sessionId === null ? {} : { 'mcp-session-id': sessionId }),
        },
        body: JSON.stringify(body),
      });
    const opened = await post({
      jsonrpc: '2.0',
      id: ++id,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'synthetic', version: '0' } },
    });
    expect(opened.status).toBe(200);
    sessionId = opened.headers.get('mcp-session-id');
    await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    return {
      async call(name: string, args: Record<string, unknown>) {
        const response = await post({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } });
        const text = await response.text();
        const line = text.startsWith('{') ? text : (text.split('\n').find((l) => l.startsWith('data:'))?.slice(5) ?? '');
        return { status: response.status, body: JSON.parse(line) };
      },
      async tools() {
        const response = await post({ jsonrpc: '2.0', id: ++id, method: 'tools/list' });
        return (await response.json()).result.tools as { name: string; annotations: Record<string, unknown> }[];
      },
    };
  }

  beforeAll(async () => {
    app = await startTestApi(undefined, { GLOUPS_WEB_URL: WEB });
    resource = (await (await fetch(`${app.url}/.well-known/oauth-protected-resource/mcp`)).json()).resource;
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(app.db.delete(tables.oauthClient).where(like(tables.oauthClient.name, 'Synthetic agent %')));
      await Effect.runPromise(app.db.delete(tables.user).where(like(tables.user.email, 'test-agent-%')));
    });
  });

  it('points an agent with no token to where it can get one', async () => {
    const response = await fetch(`${app.url}/mcp`, { method: 'POST', body: '{}' });

    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe(
      'Bearer resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/mcp"',
    );
  });

  it('describes the MCP endpoint without inviting proof-of-possession', async () => {
    const metadata = await (await fetch(`${app.url}/.well-known/oauth-protected-resource/mcp`)).json();

    expect(metadata.resource).toBe('http://localhost:3000/mcp');
    expect(metadata.authorization_servers).toEqual(['http://localhost:3000/api/auth']);
    expect(metadata.dpop_signing_alg_values_supported).toBeUndefined();
  });

  it('offers no OpenID scope, so an agent never learns the address someone signs in with', async () => {
    const metadata = await (await fetch(`${app.url}/.well-known/oauth-authorization-server/api/auth`)).json();

    expect(metadata.scopes_supported).not.toContain('openid');
    expect(metadata.scopes_supported).not.toContain('email');
    expect(metadata.code_challenge_methods_supported).toEqual(['S256']);
  });

  it('lets a connected agent log a meal and read the day back', async () => {
    await signInAs(app.url, 'test-agent-logs');
    const { tokens } = await connect('test-agent-logs', ALL);
    const mcp = await session(tokens.access_token);

    const logged = await mcp.call('log_meal', {
      title: 'Synthetic eggs on toast',
      items: [
        { name: 'Egg', quantity: 2, unit: 'egg', grams: 100, kcal: 143, proteinG: 12.6, carbG: 0.7, fatG: 9.5 },
        { name: 'Sourdough', quantity: 1, unit: 'slice', grams: 50, kcal: 130, proteinG: 4.5, carbG: 25, fatG: 0.8 },
      ],
    });
    expect(logged.body.result.isError).toBe(false);
    const meal = logged.body.result.structuredContent.meal;
    expect(meal.totalKcal).toBe(273);

    const day = await mcp.call('get_day', { date: meal.eatenAt.slice(0, 10) });
    expect(day.body.result.isError).toBe(false);
    expect(day.body.result.structuredContent.meals.map((m: { id: string }) => m.id)).toContain(meal.id);
  });

  it('marks which tools only read', async () => {
    await signInAs(app.url, 'test-agent-hints');
    const { tokens } = await connect('test-agent-hints', 'meals:read');
    const tools = await (await session(tokens.access_token)).tools();

    expect(tools.find((tool) => tool.name === 'get_day')?.annotations.readOnlyHint).toBe(true);
    expect(tools.find((tool) => tool.name === 'log_meal')?.annotations.readOnlyHint).toBe(false);
  });

  it('refuses a write the person did not allow', async () => {
    await signInAs(app.url, 'test-agent-reader');
    const { tokens } = await connect('test-agent-reader', 'meals:read');
    const mcp = await session(tokens.access_token);

    const refused = await mcp.call('record_weight', { kg: 72.4 });

    expect(refused.body.result.isError).toBe(true);
    expect(refused.body.result.structuredContent ?? JSON.parse(refused.body.result.content[0].text)).toMatchObject({
      reason: 'scope_missing',
    });
  });

  it('never lets the app’s own session token through the MCP endpoint', async () => {
    const { body } = await signInAs(app.url, 'test-agent-session');

    const response = await fetch(`${app.url}/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${body.accessToken}`, 'content-type': 'application/json' },
      body: '{}',
    });

    expect(response.status).toBe(401);
  });

  it('ends an agent’s access at once when the person disconnects it', async () => {
    const { body } = await signInAs(app.url, 'test-agent-gone');
    const { clientId, tokens, metadata } = await connect('test-agent-gone', ALL);
    await session(tokens.access_token);

    await Effect.runPromise(
      app.db
        .select()
        .from(tables.oauthConsent)
        .where(eq(tables.oauthConsent.clientId, clientId))
        .pipe(Effect.tap((rows) => Effect.sync(() => expect(rows).toHaveLength(1)))),
    );
    const disconnected = await fetch(`${app.url}/me/agents/${clientId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${body.accessToken}` },
    });
    expect(disconnected.status).toBe(204);

    const after = await fetch(`${app.url}/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokens.access_token}`, 'content-type': 'application/json' },
      body: '{}',
    });
    expect(after.status).toBe(401);
    const refreshed = await fetch(at(metadata.token_endpoint), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: clientId, resource }),
    });
    expect(refreshed.status).toBe(400);
  });

  it('withholds the consent edits that would leave tokens working, and client administration', async () => {
    for (const path of ['/api/auth/oauth2/delete-consent', '/api/auth/oauth2/update-consent', '/api/auth/admin/oauth2/create-client']) {
      const response = await fetch(`${app.url}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: WEB },
        body: '{}',
      });
      expect(response.status).toBe(404);
    }
  });

  /** The web's own session: signed in from its Origin, kept in a cookie. */
  async function webSession(label: string) {
    const jar = new Jar();
    const signedIn = await fetch(`${app.url}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB },
      body: JSON.stringify({ email: emailFor(label), password: SYNTHETIC_PASSWORD }),
    });
    expect(signedIn.status).toBe(200);
    jar.keep(signedIn);
    return jar;
  }

  it('lets the web list and disconnect agents with its cookie', async () => {
    await signInAs(app.url, 'test-agent-web-list');
    const { clientId, tokens } = await connect('test-agent-web-list', 'meals:read');
    const jar = await webSession('test-agent-web-list');

    const listed = await fetch(`${app.url}/me/agents`, { headers: { origin: WEB, cookie: jar.header } });
    expect(listed.status).toBe(200);
    expect(listed.headers.get('access-control-allow-origin')).toBe(WEB);
    expect(listed.headers.get('access-control-allow-credentials')).toBe('true');
    expect((await listed.json()).agents.map((agent: { clientId: string }) => agent.clientId)).toEqual([clientId]);

    const gone = await fetch(`${app.url}/me/agents/${clientId}`, {
      method: 'DELETE',
      headers: { origin: WEB, cookie: jar.header },
    });
    expect(gone.status).toBe(204);
    const after = await fetch(`${app.url}/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokens.access_token}`, 'content-type': 'application/json' },
      body: '{}',
    });
    expect(after.status).toBe(401);
  });

  it('refuses the cookie from anywhere but the web', async () => {
    await signInAs(app.url, 'test-agent-web-elsewhere');
    const jar = await webSession('test-agent-web-elsewhere');

    const bare = await fetch(`${app.url}/me/agents`, { headers: { cookie: jar.header } });
    const elsewhere = await fetch(`${app.url}/me/agents`, {
      headers: { origin: 'https://elsewhere.example', cookie: jar.header },
    });

    expect(bare.status).toBe(401);
    expect(elsewhere.status).toBe(401);
    expect(elsewhere.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('answers the web’s preflight, and no one else’s', async () => {
    const ask = (origin: string) =>
      fetch(`${app.url}/me/agents/some-client`, {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'DELETE' },
      });

    const web = await ask(WEB);
    const elsewhere = await ask('https://elsewhere.example');

    expect(web.status).toBe(204);
    expect(web.headers.get('access-control-allow-methods')).toContain('DELETE');
    expect(elsewhere.status).toBe(403);
  });

  it('sets no cookie for the app, which signs in without an Origin', async () => {
    const response = await fetch(`${app.url}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: emailFor('test-agent-phone'), password: SYNTHETIC_PASSWORD, name: '' }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('keeps the web’s session in a cookie, for the web’s origin only', async () => {
    const jar = new Jar();
    const response = await fetch(`${app.url}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB },
      body: JSON.stringify({ email: emailFor('test-agent-web'), password: SYNTHETIC_PASSWORD, name: '' }),
    });
    jar.keep(response);

    expect(jar.size).toBeGreaterThan(0);
    expect(response.headers.get('access-control-allow-origin')).toBe(WEB);
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');

    const elsewhere = await fetch(`${app.url}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://elsewhere.example' },
      body: JSON.stringify({ email: emailFor('test-agent-web'), password: SYNTHETIC_PASSWORD }),
    });
    expect(elsewhere.headers.getSetCookie()).toEqual([]);
    expect(elsewhere.headers.get('access-control-allow-origin')).toBeNull();
  });
});
