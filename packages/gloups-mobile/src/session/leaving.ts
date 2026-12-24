import { Outbox } from "@gloups/client/Outbox";
import { verdictOf } from "@gloups/client/verdict";
import { madeBy } from "@gloups/client/Write";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as Command from "effect/ui/Command";

import { LegacyQueue } from "#sync/LegacyQueue";

import type { PhoneSession } from "./services/KeptSession.ts";
import { overServices } from "./services/over-services.ts";
import { SignInServer } from "./services/SignInServer.ts";

/** The meals no server has heard of yet, which leaving would lose. */
export class CountUnsent extends Command.Service<CountUnsent>()(
  "session/CountUnsent",
  { success: Schema.Int }
) {
  static readonly layer = this.toLayer(
    overServices(() =>
      Effect.gen(function* () {
        const outbox = yield* Outbox;
        const legacy = yield* LegacyQueue;
        const { entries } = yield* outbox.current;

        return (
          (yield* SubscriptionRef.get(legacy.waiting)) +
          Arr.countBy(
            entries,
            (entry) =>
              entry.committed === null &&
              Arr.some(madeBy(entry), Str.startsWith("meal/"))
          )
        );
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

/** Lets go of what waits, once the server has refused the session. */
export class DropWrites extends Command.Service<DropWrites>()(
  "session/DropWrites",
  { success: Schema.Void }
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Outbox,
      ({ clear }) =>
        () =>
          clear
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
  { error: NotErased, success: Schema.Void }
) {
  static readonly layer = ({ person }: Pick<PhoneSession, "person">) =>
    this.toLayer(
      overServices(() =>
        Effect.gen(function* () {
          const api = yield* GloupsApi.Client;
          const outbox = yield* Outbox;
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
          yield* outbox.clear;
        })
      )
    );
}

/** What ends a session, over what it keeps open. */
export const layer = (session: PhoneSession) =>
  Layer.mergeAll(
    CountUnsent.layer,
    SignOut.layer(session),
    DropWrites.layer,
    EraseEverything.layer(session)
  );
