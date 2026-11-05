import { Context, type Effect } from 'effect';

/** Where a person's paid tier is kept. */
export class Subscriptions extends Context.Service<
  Subscriptions,
  {
    accountExists(userId: string): Effect.Effect<boolean>;
    grant(userId: string, productId: string, expiresAt: Date | null): Effect.Effect<void>;
    revoke(userId: string): Effect.Effect<void>;
  }
>()('gloups/account/Subscriptions') {}
