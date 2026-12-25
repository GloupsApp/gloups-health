import * as Model from '@alchemy.run/domain/Model';
import { Throttle } from '@gloups/domain/Throttle.middleware';
import { Array as Arr, ByteSize, Context, Effect, Layer, Option, Ref, Scope, String as Str, Tracer } from 'effect';
import {
  Headers,
  HttpClientRequest,
  HttpEffect,
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
} from 'effect/http';
import { RateLimits } from '../Edge/RateLimits.ts';
import { resourceMetadataUrl } from '../Edge/WellKnown.ts';
import { AgentGrants } from '../Identity/AgentGrants.ts';
import { Auth, MCP_PATH } from '../Identity/Auth.ts';
import { CurrentAgent } from './CurrentAgent.ts';

/** The longest meal a tool takes is a few kilobytes. */
const BODY_LIMIT = ByteSize.kibibytes(64);

const BEARER = 'Bearer ';

const SESSION_ID = 'mcp-session-id';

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
const authentication = Effect.fnUntraced(function* (metadataUrl: string) {
  const grants = yield* AgentGrants;
  const limits = yield* RateLimits;
  const challenge = (reason: readonly string[]) =>
    HttpServerResponse.jsonUnsafe(
      { error: 'invalid_token' },
      {
        status: 401,
        headers: {
          'www-authenticate': `${BEARER}${Arr.join([...reason, `resource_metadata="${metadataUrl}"`], ', ')}`,
        },
      },
    );

  return <E, R, E2, R2>(server: Effect.Effect<Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>, E2, R2>) =>
    Effect.gen(function* () {
      const { headers } = yield* HttpServerRequest.HttpServerRequest;
      const { authorization } = headers;
      if (authorization === undefined || !Str.startsWith(authorization, BEARER)) return challenge([]);
      const grant = yield* grants.grant(Str.slice(BEARER.length)(authorization));
      if (Option.isNone(grant)) return challenge(['error="invalid_token"']);

      // An agent works in bursts, then stops; this is a busy conversation, not a script.
      // Counted per person: agents call from shared cloud addresses.
      const allowed = yield* limits.allow({
        route: `POST ${MCP_PATH}`,
        caller: grant.value.personId,
        perMinute: 60,
      });
      if (!allowed) {
        return HttpServerResponse.jsonUnsafe(
          { error: 'too_many_requests', message: 'Too many requests: try again in a minute.' },
          { status: 429 },
        );
      }
      // One server for the whole request: a session it opens is known to no other.
      return yield* Effect.flatMap(server, inSession).pipe(
        Effect.provideService(CurrentAgent, grant.value),
        Effect.provideService(HttpServerRequest.MaxBodySize, BODY_LIMIT),
      );
    });
});

/** What the server answers, if only to say that it takes nothing but a POST. */
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;

/**
 * The server and its tools, built by the first agent let in and kept as long as
 * the Worker's memory. Most of a Worker's lives see no agent, and it has one
 * second to start: only this loads them.
 *
 * Those that come before the first is answered each build their own. A server
 * just made runs what it is sent in the request that made it, and Cloudflare
 * refuses a request that another one carries on. So it is kept for the others
 * only once that request is over.
 */
const agentsServer = Effect.gen(function* () {
  // Not the span around this Layer, which would take every later call into its own trace.
  const host = yield* Effect.context<Model.Internals | Scope.Scope | Throttle>().pipe(
    Effect.map(Context.omit(Tracer.ParentSpan)),
  );
  const load = Effect.promise(() => import('./Server.ts')).pipe(
    Effect.flatMap(({ AgentsServer }) => HttpRouter.toHttpEffect(AgentsServer)),
    // In place of the request's own context, which the server would keep: whose it was, and that it left no trace.
    Effect.updateContext((_request: Context.Context<never>) => host),
  );
  const kept = yield* Ref.make(Option.none<Effect.Success<typeof load>>());
  return { kept, load };
}).pipe(
  Effect.map(({ kept, load }) =>
    Ref.get(kept).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.tap(load, (built) => Effect.addFinalizer(() => Ref.set(kept, Option.some(built)))),
          onSome: Effect.succeed,
        }),
      ),
    ),
  ),
);

/**
 * Gloups for agents: the person's journal, through the tools their grant
 * allows. The Worker adds it to the router of `EdgeLive`.
 */
export const McpLive = Effect.gen(function* () {
  const { agentResource } = yield* Auth;
  // Nobody can say yes to an agent without a web page to do it on.
  if (Option.isNone(agentResource)) return HttpRouter.add('*', MCP_PATH, HttpServerResponse.empty({ status: 404 }));
  const authenticated = yield* authentication(resourceMetadataUrl(agentResource.value));
  const server = yield* agentsServer;
  const answer = authenticated(server);
  return HttpRouter.addAll(Arr.map(METHODS, (method) => HttpRouter.route(method, MCP_PATH, answer)));
}).pipe(Layer.unwrap);
