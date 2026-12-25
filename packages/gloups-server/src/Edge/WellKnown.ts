import { AGENT_SCOPES } from '@gloups/contracts';
import { Effect, Layer, Option } from 'effect';
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { bindingContext } from '../binding-context.ts';
import { Auth, MCP_PATH, SIGN_IN_PATH } from '../Identity/Auth.ts';
import { Settings } from '../Settings.ts';

const SERVER = '/.well-known/oauth-authorization-server';
const RESOURCE = '/.well-known/oauth-protected-resource';

/** Anyone may read how to connect: agents fetch these from their own servers or from a browser. */
const OPEN_TO_ALL = { 'access-control-allow-origin': '*' };

/** Where an agent reads what the endpoint at this address accepts, as RFC 9728 places it. */
export function resourceMetadataUrl(resource: string) {
  const { origin, pathname } = new URL(resource);
  return `${origin}${RESOURCE}${pathname}`;
}

/** Agents ask for more documents than there are, and take only a 404 for a no. */
const nothing = HttpRouter.add('*', '/.well-known/*', HttpServerResponse.empty({ status: 404 }));

/**
 * How an agent finds its way in. The sign-in endpoints and the agents' one
 * live under a path, so what describes them sits at that path's well-known
 * address, and at the root for agents that look only there.
 */
export const WellKnown = Effect.gen(function* () {
  const auth = yield* Auth;
  const { apiUrl } = yield* Settings;
  if (Option.isNone(auth.agentResource)) return nothing;
  const host = yield* bindingContext;

  // RFC 8414.
  const server = Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const instance = yield* auth.instance;
    // `Auth` has loaded it by now: named above, it would be part of the Worker's start.
    const { oauthProviderAuthServerMetadata } = yield* Effect.promise(() => import('@better-auth/oauth-provider'));
    const describe = oauthProviderAuthServerMetadata(instance, { headers: OPEN_TO_ALL });
    const described = yield* Effect.promise(() => describe(new Request(new URL(request.url, apiUrl))));
    return HttpServerResponse.fromWeb(described);
  }).pipe(Effect.provideContext(host));

  // RFC 9728. It names no proof-of-possession, which nobody here would check.
  const resource = HttpServerResponse.jsonUnsafe(
    {
      resource: auth.agentResource.value,
      authorization_servers: [new URL(SIGN_IN_PATH, apiUrl).href],
      scopes_supported: AGENT_SCOPES,
      bearer_methods_supported: ['header'],
      resource_name: 'Gloups',
    },
    { headers: { ...OPEN_TO_ALL, 'cache-control': 'public, max-age=3600' } },
  );

  return Layer.mergeAll(
    HttpRouter.add('GET', `${SERVER}${SIGN_IN_PATH}`, server),
    HttpRouter.add('GET', SERVER, server),
    HttpRouter.add('GET', `${RESOURCE}${MCP_PATH}`, resource),
    HttpRouter.add('GET', RESOURCE, resource),
    nothing,
  );
}).pipe(Layer.unwrap);
