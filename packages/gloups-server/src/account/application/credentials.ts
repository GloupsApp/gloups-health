import { Context, type Effect } from 'effect';

/** Keeps every secret and hash out of the use cases. */
export class Credentials extends Context.Service<
  Credentials,
  {
    hash(secret: string): Effect.Effect<string>;
    signAccessToken(userId: string): Effect.Effect<string>;
    /** Answers the user, or null when the token proves nothing. */
    verifyAccessToken(token: string): Effect.Effect<string | null>;
    readonly newRefreshToken: Effect.Effect<string>;
    /** Sixty bits drawn at random, so a plain hash keeps it out of reach of a leaked database. */
    readonly newRecoveryCode: Effect.Effect<string>;
  }
>()('gloups/account/Credentials') {}
