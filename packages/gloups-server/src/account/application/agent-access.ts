import { Context, Effect, Layer } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import {
  type AgentGrant,
  type AgentScope,
  InvalidAgentToken,
  MissingAgentScope,
} from '../domain/agent-access';
import { Identity } from './identity';

/** Where an agent reads what the MCP endpoint at this URL accepts, as RFC 9728 places it. */
export function resourceMetadataUrl(resource: string) {
  const url = new URL(resource);
  return `${url.origin}/.well-known/oauth-protected-resource${url.pathname}`;
}

/**
 * Agents a person connected to their account: who holds which token, how far
 * it reaches, and sending one away.
 */
export class AgentAccess extends Context.Service<
  AgentAccess,
  {
    /** The MCP endpoint's full URL, which tokens are bound to. Null until people can sign in on the web to say yes. */
    readonly resource: string | null;
    /** What this access token opens. */
    authenticate(token: string): Effect.Effect<AgentGrant, InvalidAgentToken>;
    /** Refuses a grant that does not reach this far. */
    require(grant: AgentGrant, scope: AgentScope): Effect.Effect<void, MissingAgentScope>;
    connected: Identity['Service']['connectedAgents'];
    disconnect(userId: UserId, clientId: string): Effect.Effect<void>;
    authorizationServerMetadata: Identity['Service']['authorizationServerMetadata'];
    protectedResourceMetadata: Identity['Service']['protectedResourceMetadata'];
  }
>()('@gloups/server/account/application/agent-access/AgentAccess') {
  static readonly layer = Layer.effect(
    AgentAccess,
    Effect.gen(function* () {
      const identity = yield* Identity;

      const authenticate = Effect.fn('AgentAccess.authenticate')(function* (token: string) {
        const grant = yield* identity.agentGrant(token);
        if (grant === null) return yield* InvalidAgentToken.make({});
        return grant;
      });

      const require = Effect.fn('AgentAccess.require')(function* (grant: AgentGrant, scope: AgentScope) {
        if (!grant.scopes.includes(scope)) return yield* MissingAgentScope.make({ scope });
      });

      return AgentAccess.of({
        resource: identity.agentResource,
        authenticate,
        require,
        connected: (userId) => identity.connectedAgents(userId),
        disconnect: (userId, clientId) => identity.disconnect(userId, clientId),
        authorizationServerMetadata: (request) => identity.authorizationServerMetadata(request),
        protectedResourceMetadata: (request) => identity.protectedResourceMetadata(request),
      });
    }),
  );
}
