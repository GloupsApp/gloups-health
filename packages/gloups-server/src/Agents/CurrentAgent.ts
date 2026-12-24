import { Context } from 'effect';
import type { AgentGrant } from '../Identity/AgentGrants.ts';

/** The agent calling, for whom, and how far its grant reaches. Set once per request. */
export class CurrentAgent extends Context.Service<CurrentAgent, AgentGrant>()('@gloups/server/Agents/CurrentAgent') {}
