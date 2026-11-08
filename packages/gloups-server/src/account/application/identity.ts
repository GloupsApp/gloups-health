import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';

/**
 * Where the sign-in endpoints live: /api/auth/sign-in/email and the rest.
 * Google's web client already lists /api/auth/callback/google as its return.
 */
export const SIGN_IN_PATH = '/api/auth';

/**
 * Whoever signs people in: passwords, Apple and Google. It owns its sign-in
 * endpoints, which speak the web's own Request and Response, so they cross this
 * port as they are rather than as one of Gloups' routes.
 */
export class Identity extends Context.Service<
  Identity,
  {
    /** The account this session token opens, or null when it opens none. */
    sessionOwner(token: string): Effect.Effect<UserId | null>;
    /** One request to the sign-in endpoints, answered. */
    respond(request: Request): Effect.Effect<Response>;
  }
>()('gloups/account/Identity') {}
