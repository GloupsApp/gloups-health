import { Context, type Effect } from 'effect';

/** Where a person's paid tier is kept. */
export class Subscriptions extends Context.Service<
  Subscriptions,
  {
    accountExists(userId: string): Effect.Effect<boolean>;
    /** Each answers false for an event older than the one already kept, which changes nothing. */
    grant(userId: string, productId: string, expiresAt: Date | null, eventAt: Date): Effect.Effect<boolean>;
    revoke(userId: string, eventAt: Date): Effect.Effect<boolean>;
  }
>()('@gloups/server/account/application/subscriptions') {}
