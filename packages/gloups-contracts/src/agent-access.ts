import * as Schema from 'effect/Schema';

/**
 * What a person can let an agent reach. Each area is read or written on its
 * own, so an agent that only reads can never change anything. No scope opens
 * the account itself: an agent never learns the address someone signs in with.
 */
export const AGENT_SCOPES = [
  'meals:read',
  'meals:write',
  'body:read',
  'body:write',
  'plan:read',
  'plan:write',
] as const;

export const agentScopeSchema = Schema.Literals(AGENT_SCOPES);
export type AgentScope = typeof agentScopeSchema.Type;

/** Lets an agent stay connected without asking again every hour. */
export const OFFLINE_ACCESS = 'offline_access';

export function isAgentScope(scope: string): scope is AgentScope {
  return (AGENT_SCOPES as readonly string[]).includes(scope);
}
