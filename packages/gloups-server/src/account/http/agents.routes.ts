import { Array as Arr, Effect, Layer } from 'effect';
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { NotFound } from '../../http/errors';
import { CurrentUser, webCorsHeaders } from '../../http/middleware';
import { AgentAccess } from '../application/agent-access';

export const agentsRoutes = HttpApiBuilder.group(
  GloupsApi,
  'agents',
  Effect.fnUntraced(function* (handlers) {
    const access = yield* AgentAccess;

    return handlers
      .handle('list', () =>
        CurrentUser.use((userId) => Effect.map(access.connected(userId), (agents) => ({ agents: Arr.map(agents, (agent) => ({ ...agent, scopes: [...agent.scopes] })) }))),
      )
      .handle('disconnect', ({ params }) =>
        CurrentUser.use((userId) =>
          Effect.gen(function* () {
            const agents = yield* access.connected(userId);
            if (!Arr.some(agents, (agent) => agent.clientId === params.clientId)) {
              return yield* NotFound.make({ message: 'agent_not_found' });
            }
            yield* access.disconnect(userId, params.clientId);
          }),
        ),
      );
  }),
);

/** Lets the web's pages ask before they list or disconnect with their cookie. Nobody else. */
export function agentsPreflight(webOrigin: string | undefined) {
  if (webOrigin === undefined) return Layer.empty;
  const answer = Effect.map(HttpServerRequest.HttpServerRequest, (request) =>
    request.headers.origin === webOrigin
      ? HttpServerResponse.empty({ status: 204, headers: webCorsHeaders(webOrigin) })
      : HttpServerResponse.empty({ status: 403 }),
  );
  return Layer.mergeAll(
    HttpRouter.add('OPTIONS', '/me/agents', answer),
    HttpRouter.add('OPTIONS', '/me/agents/:clientId', answer),
  );
}
