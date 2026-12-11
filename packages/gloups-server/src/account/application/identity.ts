import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type { AgentGrant, ConnectedAgent } from '../domain/agent-access';

/**
 * Where the sign-in endpoints live: /api/auth/sign-in/email and the rest.
 * Google's web client already lists /api/auth/callback/google as its return.
 */
export const SIGN_IN_PATH = '/api/auth';

/** Where agents reach a person's data. Its full URL is what their tokens are bound to. */
export const MCP_PATH = '/mcp';

/**
 * Whoever signs people in: passwords, Apple and Google. It owns its sign-in
 * endpoints, which speak the web's own Request and Response, so they cross this
 * port as they are rather than as one of Gloups' routes.
 *
 * It also lets agents in, once someone signs in on the web and agrees: it
 * registers them, issues their tokens, and says what each token opens.
 */
export class Identity extends Context.Service<
  Identity,
  {
    /** The account this session token opens, or null when it opens none. */
    sessionOwner(token: string): Effect.Effect<UserId | null>;
    /** The account the web's session cookie opens, or null when it opens none. */
    cookieOwner(cookie: string): Effect.Effect<UserId | null>;
    /** One request to the sign-in endpoints, answered. */
    respond(request: Request): Effect.Effect<Response>;
    /** Where agents reach data, such as https://api.gloups.app/mcp. Null until a web sign-in page exists. */
    readonly agentResource: string | null;
    /** What this access token opens on the MCP endpoint, or null when it opens nothing. */
    agentGrant(token: string): Effect.Effect<AgentGrant | null>;
    /** Every agent this person let in and has not sent away. */
    connectedAgents(userId: UserId): Effect.Effect<readonly ConnectedAgent[]>;
    /** Ends one agent's access at once: its grant and every token it holds. */
    disconnect(userId: UserId, clientId: string): Effect.Effect<void>;
    /** How an agent finds where to sign in, as RFC 8414 describes it. */
    authorizationServerMetadata(request: Request): Effect.Effect<Response>;
    /** What the MCP endpoint accepts, as RFC 9728 describes it. */
    protectedResourceMetadata(request: Request): Effect.Effect<Response>;
  }
>()('@gloups/server/account/application/identity') {}
