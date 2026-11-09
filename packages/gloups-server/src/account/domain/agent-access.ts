import { type AgentScope, agentScopeSchema } from '@gloups/contracts';
import { Schema } from 'effect';
import type { UserId } from '../../shared/domain/user-id';

export { AGENT_SCOPES, OFFLINE_ACCESS, agentScopeSchema, isAgentScope, type AgentScope } from '@gloups/contracts';

/** What an agent asks for when it names nothing: reading, never writing. */
export const DEFAULT_AGENT_SCOPES: readonly AgentScope[] = ['meals:read', 'body:read', 'plan:read'];

/** What one access token opens: whose data, through which agent, and how far. */
export interface AgentGrant {
  readonly userId: UserId;
  readonly clientId: string;
  readonly scopes: readonly AgentScope[];
}

/** An agent someone connected, as their settings list it. */
export interface ConnectedAgent {
  readonly clientId: string;
  readonly name: string;
  readonly uri: string | null;
  readonly icon: string | null;
  readonly scopes: readonly AgentScope[];
  readonly connectedAt: Date;
}

/** The token names no live grant: never issued, expired, revoked, or for another resource. */
export class InvalidAgentToken extends Schema.TaggedError<InvalidAgentToken, { readonly brand: unique symbol }>()(
  'InvalidAgentToken',
  {},
) {}

/** The grant is live but does not reach this far. */
export class MissingAgentScope extends Schema.TaggedError<MissingAgentScope, { readonly brand: unique symbol }>()(
  'MissingAgentScope',
  { scope: agentScopeSchema },
) {}
