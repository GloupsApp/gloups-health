import { EdgeApi, SignedWebhook, WebhookRefused } from '@gloups/contracts';
import { Account } from '@gloups/domain/Account/Account.aggregate';
import { RecordStoreEvent } from '@gloups/domain/Account/RecordStoreEvent.command';
import { AccountDirectory } from '@gloups/domain/AccountDirectory.external';
import { PersonId } from '@gloups/domain/Person.id';
import { isPaid } from '@gloups/domain/rules/billing';
import { Array as Arr, Clock, Effect, Layer, Option, Redacted } from 'effect';
import { Mac } from 'effect/crypto';
import { HttpServerRequest } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { Settings } from '../Settings.ts';
import { Subscriptions } from './Subscriptions.ts';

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
    const subscriptions = yield* Subscriptions;

    const record = (said: Omit<RecordStoreEvent, '_tag'>, commandId: string) =>
      accounts.send(RecordStoreEvent.make(said), { commandId }).pipe(
        Effect.map(({ events }) => events.length > 0),
        // Said before, in other words or at a time the store did not give: the first time counts.
        Effect.catchTag('CommandIdReused', () => Effect.succeed(false)),
      );

    /** Whom of these we know. Someone who left, or a purchase made before signing in, is no error on the store's side. */
    const known = (names: readonly string[]) =>
      Effect.filter(Arr.map(names, (name) => PersonId.make(name)), (person) => directory.exists({ person }), {
        concurrency: 1,
      });

    /**
     * A subscription restored on another account goes there with what is left
     * of it. The event does not say until when: the account it leaves knows,
     * or the store does, when that account is gone.
     */
    const transfer = Effect.fnUntraced(function* (
      event: { readonly id: string; readonly from: readonly string[]; readonly to: readonly string[] },
      saidAt: number,
    ) {
      const [to] = yield* known(event.to);
      const from = yield* known(Arr.difference(event.from, event.to));
      const left = yield* Effect.forEach(from, (person) => accounts.get(person), { concurrency: 1 });
      const paid = Arr.findFirst(left, ({ plan }) => isPaid(plan, saidAt) && plan.paidUntil !== null);

      const said = { product: null, saidAt };
      let handled = false;
      // First, and then the rest: told again after a failure between the two, the plan is still there to be read.
      if (to !== undefined) {
        const paidUntil = Option.isSome(paid) ? paid.value.plan.paidUntil : yield* subscriptions.paidUntil(to);
        handled = yield* record({ ...said, person: to, type: 'TRANSFER', paidUntil }, `${event.id}:${to}`);
      }
      for (const person of from) {
        handled = (yield* record({ ...said, person, type: 'EXPIRATION', paidUntil: null }, `${event.id}:${person}`)) || handled;
      }
      return handled;
    });

    return handlers.handle(
      'webhook',
      Effect.fnUntraced(function* ({ payload: { event } }) {
        const saidAt = event.event_timestamp_ms ?? (yield* Clock.currentTimeMillis);
        const { transferred_from: from, transferred_to: to } = event;
        if (from !== undefined && to !== undefined) {
          return { handled: yield* transfer({ id: event.id, from, to }, saidAt) };
        }
        if (event.app_user_id === undefined) return { handled: false };
        const [person] = yield* known([event.app_user_id]);
        if (person === undefined) return { handled: false };
        const { expiration_at_ms: paidUntil = null, product_id: product = null, type } = event;
        return { handled: yield* record({ person, type, product, paidUntil, saidAt }, event.id) };
      }),
    );
  }),
);
