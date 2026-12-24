import { SavedMe } from "@gloups/client/saved";
import type { PersonId } from "@gloups/domain/Person.id";
import { isPaid } from "@gloups/domain/rules/billing";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { identity } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Command from "effect/ui/Command";

import { Purchases } from "#native/services/Purchases";
import { overServices } from "#session/services/over-services";

/** The store tells the server of a purchase, which takes a moment. */
const PATIENCE = "12 seconds";

/** Whether the account pays, once the server has heard it from the store. */
const isPaidSoon = (person: PersonId) =>
  SavedMe.changes({ person }).pipe(
    Stream.map(AsyncResult.value),
    Stream.map(Option.flatMap(({ state }) => state)),
    Stream.mapEffect((account) =>
      Effect.map(Clock.currentTimeMillis, (now) =>
        Option.exists(account, ({ plan }) => isPaid(plan, now))
      )
    ),
    Stream.filter(identity),
    Stream.runHead,
    Effect.map(Option.isSome),
    Effect.timeoutOrElse({
      duration: PATIENCE,
      orElse: () => Effect.succeed(false),
    })
  );

/** What the store says for this person, null where it says nothing. */
export const Offer = Schema.Struct({
  /** With its currency, as the store writes it. */
  price: Schema.NullOr(Schema.String),
  /** Where to change or end the subscription. */
  managementUrl: Schema.NullOr(Schema.String),
});

export class ReadOffer extends Command.Service<ReadOffer>()(
  "billing/ReadOffer",
  { success: Offer }
) {
  static readonly layer = this.toLayer(
    overServices(() =>
      Effect.flatMap(Purchases, ({ managementUrl, monthlyPrice }) =>
        Effect.all(
          {
            managementUrl: Effect.orElseSucceed(managementUrl, () => null),
            price: Effect.orElseSucceed(monthlyPrice, () => null),
          },
          { concurrency: "unbounded" }
        )
      )
    )
  );
}

export const Bought = Schema.Literals([
  "paid",
  /** Bought, and the server has yet to hear of it. */
  "pending",
  "cancelled",
  "unavailable",
  "failed",
]);

export class BuyMonthly extends Command.Service<BuyMonthly>()(
  "billing/BuyMonthly",
  { success: Bought }
) {
  static readonly layer = (person: PersonId) =>
    this.toLayer(
      overServices(() =>
        Purchases.use(({ buyMonthly }) => buyMonthly).pipe(
          Effect.andThen(isPaidSoon(person)),
          Effect.map((paid) => (paid ? "paid" : "pending")),
          Effect.catchTags({
            NativeError: () => Effect.succeed("failed" as const),
            PurchaseCancelled: () => Effect.succeed("cancelled" as const),
            PurchasesUnavailable: () => Effect.succeed("unavailable" as const),
          })
        )
      )
    );
}

export const Restored = Schema.Literals([
  "paid",
  /** The store account holds no subscription. */
  "none",
  "unreachable",
]);

export class RestorePurchases extends Command.Service<RestorePurchases>()(
  "billing/RestorePurchases",
  { success: Restored }
) {
  static readonly layer = (person: PersonId) =>
    this.toLayer(
      overServices(() =>
        Purchases.use(({ restore }) => restore).pipe(
          Effect.andThen(isPaidSoon(person)),
          Effect.map((paid) => (paid ? "paid" : "none")),
          Effect.orElseSucceed(() => "unreachable" as const)
        )
      )
    );
}

/**
 * The store, under this person's id: the server reads it in the store's events
 * to know whom a purchase unlocks.
 */
export const layer = (person: PersonId) =>
  Layer.mergeAll(
    ReadOffer.layer,
    BuyMonthly.layer(person),
    RestorePurchases.layer(person),
    Purchases.use(({ signIn }) => signIn(person)).pipe(
      Effect.ignore,
      Effect.forkScoped,
      Layer.effectDiscard
    )
  );
