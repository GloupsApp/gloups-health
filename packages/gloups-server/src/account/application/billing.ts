import { Clock, Context, Effect, Layer } from 'effect';
import { billingAction, type BillingEvent } from '../domain/billing';
import { Subscriptions } from './subscriptions';
import { dateAt } from '../../shared/domain/wall-clock';

export class Billing extends Context.Service<
  Billing,
  {
    /** Answers whether the event changed anything. */
    handle(event: BillingEvent): Effect.Effect<{ handled: boolean }>;
  }
>()('@gloups/server/account/application/billing') {
  static readonly layer = Layer.effect(
    Billing,
    Effect.gen(function* () {
      const subscriptions = yield* Subscriptions;

      const handle = Effect.fn('Billing.handle')(function* (event: BillingEvent) {
        // An event for someone we do not know is not an error on their side.
        if (!(yield* subscriptions.accountExists(event.userId))) return { handled: false };

        const action = billingAction(event.type, event.expiresAtMs);
        if (action === 'none') return { handled: false };
        const eventAt = dateAt(event.eventAtMs ?? (yield* Clock.currentTimeMillis));
        if (action === 'grant') {
          const { expiresAtMs } = event;
          const expiresAt = expiresAtMs === null || expiresAtMs === undefined ? null : dateAt(expiresAtMs);
          return { handled: yield* subscriptions.grant(event.userId, event.productId ?? 'unknown', expiresAt, eventAt) };
        }
        return { handled: yield* subscriptions.revoke(event.userId, eventAt) };
      });

      return Billing.of({ handle });
    }),
  );
}
