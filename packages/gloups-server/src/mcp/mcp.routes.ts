import { Effect, Layer, Ref, String as Str } from 'effect';
import { McpProtocol, McpServer } from 'effect/ai';
import {
  Headers,
  HttpClientRequest,
  HttpEffect,
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
} from 'effect/http';
import { AgentAccess, resourceMetadataUrl } from '../account/application/agent-access';
import { MCP_PATH } from '../account/application/identity';
import { throttle } from '../http/middleware';
import type { RateLimiter, Throttle } from '../http/rate-limit';
import { CurrentAgent } from './current-agent';
import { GloupsToolHandlers, GloupsTools } from './tools';

const MINUTE = 60_000;

/**
 * An agent works in bursts, then stops; this is a busy conversation, not a script.
 * Counted per person: agents call from shared cloud addresses.
 */
const agentLimits: Throttle = {
  short: { ttl: MINUTE, limit: 60, byUser: true },
  long: { ttl: 60 * MINUTE, limit: 1_000, byUser: true },
};

const INSTRUCTIONS = `Gloups is the person's food and weight journal. Read a day before you suggest anything, and log only what they say they ate. Calories and macros you log are kept as you give them, so work them out per portion. Never guess a weight.`;

const SESSION_ID = 'mcp-session-id';

/** One is opened for each request, so few are of any use at once. */
const MAX_SESSIONS = 1_000;

/** What an agent opens a session with. A version nobody knows gets the latest that has sessions. */
const initialize = (protocolVersion = '') =>
  HttpClientRequest.post(MCP_PATH).pipe(
    HttpClientRequest.accept('application/json, text/event-stream'),
    HttpClientRequest.bodyJsonUnsafe({
      jsonrpc: '2.0',
      id: 0,
      method: 'initialize',
      params: { protocolVersion, capabilities: {}, clientInfo: { name: 'Gloups', version: '1.0.0' } },
    }),
    HttpServerRequest.fromClientRequest,
  );

/**
 * Answers a request that names a session in one opened for it here. The server
 * keeps its sessions in memory, and Cloudflare sends each request to any of
 * its isolates, where that session is not known. Nothing is lost: ours hold a
 * protocol's version and no more, since the token says who calls.
 */
const inSession = <E, R>(answer: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    if (request.headers[SESSION_ID] === undefined) return yield* answer;
    const opened = yield* Ref.make('');
    yield* HttpEffect.toHandled(answer, (_, { headers }) => Ref.set(opened, headers[SESSION_ID] ?? '')).pipe(
      Effect.provideService(HttpServerRequest.HttpServerRequest, initialize(request.headers['mcp-protocol-version'])),
      Effect.withTracerEnabled(false),
    );
    const session = yield* Ref.get(opened);
    const headers = Headers.set(request.headers, SESSION_ID, session);
    return yield* Effect.provideService(answer, HttpServerRequest.HttpServerRequest, request.modify({ headers }));
  });

/**
 * Refuses a request without a live grant, pointing the agent to where it can
 * get one, as RFC 9728 asks. Every tool then runs for the grant's owner.
 */
function authentication(limiter: RateLimiter | undefined, metadataUrl: string) {
  return HttpRouter.middleware<{ provides: CurrentAgent }>()(
    Effect.gen(function* () {
      const access = yield* AgentAccess;
      const challenge = (error?: string) =>
        HttpServerResponse.jsonUnsafe(
          { error: error ?? 'invalid_token' },
          {
            status: 401,
            headers: {
              'www-authenticate':
                error === undefined
                  ? `Bearer resource_metadata="${metadataUrl}"`
                  : `Bearer error="${error}", resource_metadata="${metadataUrl}"`,
            },
          },
        );

      return (effect) =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;
          const authorization = request.headers.authorization;
          if (authorization === undefined || !Str.startsWith(authorization, 'Bearer ')) return challenge();
          const grant = yield* access
            .authenticate(Str.slice(authorization, 'Bearer '.length))
            .pipe(Effect.option);
          if (grant._tag === 'None') return challenge('invalid_token');
          yield* throttle(limiter, `POST ${MCP_PATH}`, agentLimits, grant.value.userId);
          return yield* inSession(effect).pipe(Effect.provideService(CurrentAgent, grant.value));
        }).pipe(
          Effect.catchTag('TooManyRequests', ({ message }) =>
            Effect.succeed(HttpServerResponse.jsonUnsafe({ error: 'too_many_requests', message }, { status: 429 })),
          ),
        );
    }),
  ).layer;
}

/** Gloups for agents: the person's journal, through the tools their grant allows. */
export function mcpRoutes(limiter: RateLimiter | undefined) {
  return Effect.service(AgentAccess).pipe(
    Effect.map((access) => {
      if (access.resource === null) return Layer.empty;
      return McpServer.layerHttp({
        name: 'Gloups',
        version: '1.0.0',
        instructions: INSTRUCTIONS,
        websiteUrl: 'https://gloups.app',
        path: MCP_PATH,
        protocols: [McpProtocol.v2026_07_28, McpProtocol.v2025_11_25, McpProtocol.v2025_06_18],
        allowSubscriptions: false,
        maxSessions: MAX_SESSIONS,
        registrations: McpServer.toolkit(GloupsTools).pipe(Layer.provide(GloupsToolHandlers)),
      }).pipe(Layer.provide(authentication(limiter, resourceMetadataUrl(access.resource))));
    }),
    Layer.unwrap,
  );
}
