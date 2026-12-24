import { Outbox } from "@gloups/client/Outbox";
import type { Draft } from "@gloups/client/Write";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

/** The phone could not store what the person did, so nothing changed. */
export const NotKept = Schema.TaggedStruct("NotKept", {});

/** Keeps a write under an id of its own, to its end even if its screen closes. */
export const keeping = Effect.map(
  Outbox,
  ({ add }) =>
    (draft: Draft) =>
      Effect.sync(() => SecureRandom.uuidV4Unsafe()).pipe(
        Effect.flatMap((commandId) => add(draft, commandId)),
        Effect.mapError(() => NotKept.make({})),
        Effect.uninterruptible
      )
);
