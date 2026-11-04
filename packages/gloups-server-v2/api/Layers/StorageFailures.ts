import { Effect } from "effect";

import type { PersistenceError } from "../../persistence/Errors/PersistenceError";
import { internalError } from "../Definitions/ApiErrors";

export function handleStorageFailure<A, E, R>(
  effect: Effect.Effect<A, E | PersistenceError, R>
) {
  return effect.pipe(
    Effect.catchTag("PersistenceError", () =>
      Effect.logError("Database request failed").pipe(
        Effect.andThen(Effect.fail(internalError))
      )
    )
  );
}
