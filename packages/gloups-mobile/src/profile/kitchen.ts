import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import type { PersonId } from "@gloups/domain/Person.id";
import { KitchenChange } from "@gloups/domain/rules/kitchen";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Command from "effect/ui/Command";

/**
 * Saves each choice of the kitchen as it is made, and nothing of the others.
 * They land in the order they were made, and one on its way arrives even if
 * the page closes on it. Answers from where on the account shows it.
 */
export class ChangeKitchen extends Command.Service<ChangeKitchen>()(
  "profile/ChangeKitchen",
  {
    args: { change: KitchenChange },
    error: Schema.Literal("failed"),
    success: Schema.Int,
  }
) {}

export const layer = (person: PersonId) =>
  ChangeKitchen.toLayer(
    Effect.gen(function* () {
      const api = yield* GloupsApi.Client;
      const scope = yield* Effect.scope;
      const turn = yield* Semaphore.make(1);

      return ({ change }) =>
        api.ChangeKitchen({ change, person }).pipe(
          Effect.timeout("30 seconds"),
          Effect.map(({ version }) => version),
          Effect.catchCause(() => Effect.fail("failed" as const)),
          (send) => turn.withPermit(send),
          Effect.forkIn(scope, { startImmediately: true }),
          Effect.flatMap(Fiber.join)
        );
    })
  );
