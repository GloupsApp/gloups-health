import { Outbox } from "@gloups/client/Outbox";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { SetPantry } from "@gloups/domain/Kitchen/SetPantry.command";
import type { PersonId } from "@gloups/domain/Person.id";
import { Kitchen } from "@gloups/domain/rules/kitchen";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Command from "effect/ui/Command";

import { overServices } from "#session/services/over-services";

/**
 * Saves the kitchen as each choice is made. They land in the order they were
 * made, and one on its way arrives even if the page closes on it.
 */
export class SaveKitchen extends Command.Service<SaveKitchen>()(
  "profile/SaveKitchen",
  {
    args: { kitchen: Kitchen },
    error: Schema.Literal("failed"),
    success: Schema.Void,
  }
) {
  static readonly layer = (person: PersonId) =>
    this.toLayer(
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const scope = yield* Effect.scope;
        const turn = yield* Semaphore.make(1);

        return ({ kitchen }) =>
          api.SetKitchen({ kitchen, person }).pipe(
            Effect.timeout("30 seconds"),
            Effect.asVoid,
            Effect.catchCause(() => Effect.fail("failed" as const)),
            (send) => turn.withPermit(send),
            Effect.forkIn(scope, { startImmediately: true }),
            Effect.flatMap(Fiber.join)
          );
      })
    );
}

/** Says what is always at home. It waits for a network like the shopping. */
export class SavePantry extends Command.Service<SavePantry>()(
  "profile/SavePantry",
  { args: { pantry: Schema.Array(Schema.String) }, success: Schema.Void }
) {
  static readonly layer = (person: PersonId) =>
    this.toLayer(
      overServices(({ pantry }: { readonly pantry: readonly string[] }) =>
        Outbox.use(({ add }) =>
          add(
            { write: SetPantry.make({ pantry, person }) },
            SecureRandom.uuidV4Unsafe()
          )
        ).pipe(Effect.ignore)
      )
    );
}

export const layer = (person: PersonId) =>
  Layer.merge(SaveKitchen.layer(person), SavePantry.layer(person));
