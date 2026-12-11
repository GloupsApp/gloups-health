import { Context } from 'effect';
import type { AgentGrant } from '../account/domain/agent-access';

/** The agent calling, for whom, and how far its grant reaches. Set once per request. */
export class CurrentAgent extends Context.Service<CurrentAgent, AgentGrant>()(
  '@gloups/server/mcp/current-agent/CurrentAgent',
) {}
