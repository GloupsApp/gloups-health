import * as RevenueCat from '@distilled.cloud/revenuecat';
import type { PersonId } from '@gloups/domain/Person.id';
import { Array as Arr, Context, Effect, Layer, Option, Order } from 'effect';
import { HttpClient } from 'effect/http';
import { Settings } from '../Settings.ts';
import { observeDependency } from '../Telemetry/Metrics.ts';

/** What the store knows of a person's subscription now, for the event that does not say. */
export class Subscriptions extends Context.Service<
  Subscriptions,
  {
    /** When what they pay for ends. Null when nothing is active, or nothing says when it ends. */
    paidUntil(person: PersonId): Effect.Effect<number | null>;
  }
>()('@gloups/server/Billing/Subscriptions') {}

/** RevenueCat's own answer. One that does not come is a defect: the store then sends its event again. */
export const SubscriptionsLive = Layer.effect(
  Subscriptions,
  Effect.gen(function* () {
    const { storeApi } = yield* Settings;
    const http = yield* HttpClient.HttpClient;
    return Subscriptions.of({
      paidUntil: Effect.fn('Subscriptions.paidUntil')(function* (person) {
        if (Option.isNone(storeApi)) {
          yield* Effect.logWarning('A subscription changed hands, and nothing here can ask until when it is paid');
          return null;
        }
        const { key: apiKey, project } = storeApi.value;
        const { items } = yield* RevenueCat.listCustomerActiveEntitlements({
          project_id: project,
          customer_id: person,
        }).pipe(
          Effect.catchTag('NotFound', () => Effect.succeed({ items: [] })),
          observeDependency({ dependency: 'store', operation: 'entitlements', provider: 'revenuecat' }),
          Effect.provideService(
            RevenueCat.Credentials,
            Effect.succeed({ apiKey, apiBaseUrl: RevenueCat.DEFAULT_API_BASE_URL }),
          ),
          Effect.provideService(HttpClient.HttpClient, http),
          // The address names the person, and an error would carry it to the logs.
          Effect.catch(({ _tag }) => Effect.die(new Error(`The store did not say what is paid: ${_tag}`))),
        );
        const ends = Arr.flatMap(items, ({ expires_at }) => (expires_at === null ? [] : [expires_at]));
        return Arr.isArrayNonEmpty(ends) ? Arr.max(ends, Order.Number) : null;
      }),
    });
  }),
);
