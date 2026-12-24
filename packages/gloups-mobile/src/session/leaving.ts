import { Outbox } from "@gloups/client/Outbox";
import { verdictOf } from "@gloups/client/verdict";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as Command from "effect/ui/Command";

import { LegacyQueue } from "#sync/LegacyQueue";
import { bringsMeal, isTheirs, roots } from "#sync/writes";

import type { PhoneSession } from "./services/KeptSession.ts";
import { overServices } from "./services/over-services.ts";
import { SignInServer } from "./services/SignInServer.ts";

/** What leaving would lose: `areMeals` when it is meals and nothing else. */
export const Unsent = Schema.Struct({
  areMeals: Schema.Boolean,
  count: Schema.Int,
});

/** What they did that no server has heard of yet. */
export class CountUnsent extends Command.Service<CountUnsent>()(
  "session/CountUnsent",
  {
    success: Unsent,
  }
) {
  static readonly layer = this.toLayer(
    overServices(() =>
      Effect.gen(function* () {
        const outbox = yield* Outbox;
        const legacy = yield* LegacyQueue;
        const { entries, unread } = yield* outbox.current;
        const meals = yield* SubscriptionRef.get(legacy.waiting);
        const waiting = roots(
          Arr.filter(
            entries,
            (entry) => entry.committed === null && isTheirs(entry)
          )
        );

        return {
          // Nobody knows what a row was that cannot be read.
          areMeals:
            Arr.isReadonlyArrayEmpty(unread) && Arr.every(waiting, bringsMeal),
          count: meals + waiting.length + unread.length,
        };
      })
    )
  );
}

/** Signs out of the server. The account keeps everything. */
export class SignOut extends Command.Service<SignOut>()("session/SignOut", {
  success: Schema.Void,
}) {
  static readonly layer = ({ token }: Pick<PhoneSession, "token">) =>
    this.toLayer(
      overServices(() =>
        Effect.gen(function* () {
          const outbox = yield* Outbox;
          const server = yield* SignInServer;
          // It takes back the photos of meals never sent, under this session.
          yield* outbox.clear;
          yield* server.signOut(token);
        })
      )
    );
}

/** Why nothing was erased. */
export const NotErased = Schema.Literals(["network", "server"]);
export type NotErased = typeof NotErased.Type;

/**
 * Has the server erase the account, which ends its session at once. When it
 * cannot be told, everything stays: a phone emptied while the account lives on
 * would leave the data out of reach of the person who wanted it gone.
 */
export class EraseEverything extends Command.Service<EraseEverything>()(
  "session/EraseEverything",
  {
    error: NotErased,
    success: Schema.Void,
  }
) {
  static readonly layer = ({ person }: Pick<PhoneSession, "person">) =>
    this.toLayer(
      overServices(() =>
        Effect.gen(function* () {
          const api = yield* GloupsApi.Client;
          yield* api.EraseAccount({ person }).pipe(
            Effect.timeout("30 seconds"),
            Effect.catchCause((cause) =>
              Effect.fail<NotErased>(
                cause.pipe(verdictOf, Predicate.isTagged("Away"))
                  ? "network"
                  : "server"
              )
            )
          );
        })
      )
    );
}

/** What ends a session, over what it keeps open. */
export const layer = (session: PhoneSession) =>
  Layer.mergeAll(
    CountUnsent.layer,
    SignOut.layer(session),
    EraseEverything.layer(session)
  );
