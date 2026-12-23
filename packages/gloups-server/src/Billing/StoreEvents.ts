import { EdgeApi, SignedWebhook, WebhookRefused } from '@gloups/contracts';
import { Account } from '@gloups/domain/Account/Account.aggregate';
import { RecordStoreEvent } from '@gloups/domain/Account/RecordStoreEvent.command';
import { AccountDirectory } from '@gloups/domain/AccountDirectory.external';
import { PersonId } from '@gloups/domain/Person.id';
import { Clock, Effect, Layer, Option, Redacted } from 'effect';
import { Mac } from 'effect/crypto';
import { HttpServerRequest } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { Settings } from '../Settings.ts';

const utf8 = new TextEncoder();

/** Compares the whole secret whatever was sent, so that the time it takes tells nothing. */
export const SignedWebhookLive = Layer.effect(
  SignedWebhook,
  Effect.gen(function* () {
    const { storeSecret } = yield* Settings;
    return Effect.fn('SignedWebhook')(function* (effect) {
      const { headers } = yield* HttpServerRequest.HttpServerRequest;
      const sent = utf8.encode(headers.authorization ?? '');
      const signed = Option.exists(storeSecret, (secret) => Mac.timingSafeEqual(sent, utf8.encode(Redacted.value(secret))));
      return yield* signed ? effect : WebhookRefused.make({});
    });
  }),
);

/** What the store says of a subscription, kept on the account it is about. */
export const StoreEvents = HttpApiBuilder.group(
  EdgeApi,
  'billing',
  Effect.fnUntraced(function* (handlers) {
    const accounts = yield* Account;
    const directory = yield* AccountDirectory;
    return handlers.handle(
      'webhook',
      Effect.fnUntraced(function* ({ payload: { event } }) {
        if (event.app_user_id === undefined) return { handled: false };
        const person = PersonId.make(event.app_user_id);
        // Someone who left, or a purchase made before signing in, is no error on the store's side.
        if (!(yield* directory.exists({ person }))) return { handled: false };

        const said = RecordStoreEvent.make({
          person,
          type: event.type,
          product: event.product_id ?? null,
          paidUntil: event.expiration_at_ms ?? null,
          saidAt: event.event_timestamp_ms ?? (yield* Clock.currentTimeMillis),
        });
        return yield* accounts.send(said, { commandId: event.id }).pipe(
          Effect.map(({ events }) => ({ handled: events.length > 0 })),
          // Said before, in other words or at a time the store did not give: the first time counts.
          Effect.catchTag('CommandIdReused', () => Effect.succeed({ handled: false })),
        );
      }),
    );
  }),
);
