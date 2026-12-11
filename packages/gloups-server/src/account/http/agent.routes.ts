import { Effect, Layer, Record as Rec } from 'effect';
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { AgentAccess } from '../application/agent-access';
import { MCP_PATH, SIGN_IN_PATH } from '../application/identity';

/** Anyone may read how to connect: agents fetch these from their own servers or a browser. */
const openToAll = { 'access-control-allow-origin': '*' };

function document(answer: (request: Request) => Effect.Effect<Response>) {
  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const response = yield* answer(new Request(new URL(request.url, 'http://localhost'), { method: 'GET' }));
    const headers = new Headers(response.headers);
    for (const [name, value] of Rec.toEntries(openToAll)) headers.set(name, value);
    return HttpServerResponse.fromWeb(
      new Response(response.body, { status: response.status, statusText: response.statusText, headers }),
    );
  });
}

/**
 * How an agent finds its way in. The sign-in endpoints live under a path, so
 * their metadata sits at that path's well-known address, and at the root for
 * agents that look only there.
 */
export const agentRoutes = Layer.unwrap(
  AgentAccess.pipe(
    Effect.map((access) => {
      if (access.resource === null) return Layer.empty;
      const server = document(access.authorizationServerMetadata);
      const resource = document(access.protectedResourceMetadata);
      return Layer.mergeAll(
        HttpRouter.add('GET', `/.well-known/oauth-authorization-server${SIGN_IN_PATH}`, server),
        HttpRouter.add('GET', '/.well-known/oauth-authorization-server', server),
        HttpRouter.add('GET', `/.well-known/oauth-protected-resource${MCP_PATH}`, resource),
        HttpRouter.add('GET', '/.well-known/oauth-protected-resource', resource),
      );
    }),
  ),
);
