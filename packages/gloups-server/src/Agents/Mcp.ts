import { Array as Arr, ByteSize, Effect, Layer, Option, String as Str } from 'effect';
import { McpProtocol, McpServer } from 'effect/ai';
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { RateLimits } from '../Edge/RateLimits.ts';
import { resourceMetadataUrl } from '../Edge/WellKnown.ts';
import { AgentGrants } from '../Identity/AgentGrants.ts';
import { Auth, MCP_PATH } from '../Identity/Auth.ts';
import { CurrentAgent, GloupsToolHandlers, GloupsTools } from './Tools.ts';

const INSTRUCTIONS = `Gloups is the person's food and weight journal. Read a day before you suggest anything, and log only what they say they ate. Calories and macros you log are kept as you give them, so work them out per portion. Never guess a weight.`;

/** The longest meal a tool takes is a few kilobytes. */
const BODY_LIMIT = ByteSize.kibibytes(64);

const BEARER = 'Bearer ';

/**
 * Refuses a request without a live grant, pointing the agent to where it can
 * get one, as RFC 9728 asks. Every tool then runs for the grant's owner.
 */
const authentication = (metadataUrl: string) =>
  HttpRouter.middleware<{ provides: CurrentAgent }>()(
    Effect.gen(function* () {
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

      return (effect) =>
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
          return yield* effect.pipe(
            Effect.provideService(CurrentAgent, grant.value),
            Effect.provideService(HttpServerRequest.MaxBodySize, BODY_LIMIT),
          );
        });
    }),
  ).layer;

/**
 * Gloups for agents: the person's journal, through the tools their grant
 * allows. The Worker adds it to the router of `EdgeLive`.
 */
export const McpLive = Auth.pipe(
  Effect.map(({ agentResource }) =>
    Option.match(agentResource, {
      // Nobody can say yes to an agent without a web page to do it on.
      onNone: () => HttpRouter.add('*', MCP_PATH, HttpServerResponse.empty({ status: 404 })),
      onSome: (resource) =>
        McpServer.layerHttp({
          name: 'Gloups',
          version: '1.0.0',
          instructions: INSTRUCTIONS,
          websiteUrl: 'https://gloups.app',
          path: MCP_PATH,
          protocols: [McpProtocol.v2026_07_28, McpProtocol.v2025_11_25, McpProtocol.v2025_06_18],
          allowSubscriptions: false,
          registrations: McpServer.toolkit(GloupsTools).pipe(Layer.provide(GloupsToolHandlers)),
        }).pipe(Layer.provide(authentication(resourceMetadataUrl(resource)))),
    }),
  ),
  Layer.unwrap,
);
