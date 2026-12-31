import { Layer } from 'effect';
import { McpProtocol, McpServer } from 'effect/ai';
import { MCP_PATH } from '../Identity/Auth.ts';
import { GloupsToolHandlers, GloupsTools } from './Tools.ts';

const INSTRUCTIONS = `Gloups is the person's food and weight journal. Read a day before you suggest anything, and log only what they say they ate. Calories and macros you log are kept as you give them, so work them out per portion. Never guess a weight.`;

/** One is opened for each request, so few are of any use at once. */
const MAX_SESSIONS = 1_000;

/** What answers an agent already let in. `Mcp.ts` loads it with the first one that calls. */
export const AgentsServer = McpServer.layerHttp({
  name: 'Gloups',
  version: '1.0.0',
  instructions: INSTRUCTIONS,
  websiteUrl: 'https://gloups.app',
  path: MCP_PATH,
  protocols: [McpProtocol.v2026_07_28, McpProtocol.v2025_11_25, McpProtocol.v2025_06_18],
  allowSubscriptions: false,
  maxSessions: MAX_SESSIONS,
  registrations: McpServer.toolkit(GloupsTools).pipe(Layer.provide(GloupsToolHandlers)),
});
