import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { NotFound } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { AgentAccess } from '../application/agent-access';

export const agentsRoutes = HttpApiBuilder.group(
  GloupsApi,
  'agents',
  Effect.fnUntraced(function* (handlers) {
    const access = yield* AgentAccess;

    return handlers
      .handle('list', () =>
        CurrentUser.use((userId) => Effect.map(access.connected(userId), (agents) => ({ agents: agents.map((agent) => ({ ...agent, scopes: [...agent.scopes] })) }))),
      )
      .handle('disconnect', ({ params }) =>
        CurrentUser.use((userId) =>
          Effect.gen(function* () {
            const agents = yield* access.connected(userId);
            if (!agents.some((agent) => agent.clientId === params.clientId)) {
              return yield* new NotFound({ message: 'agent_not_found' });
            }
            yield* access.disconnect(userId, params.clientId);
          }),
        ),
      );
  }),
);
