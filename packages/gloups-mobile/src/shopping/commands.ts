import { Outbox } from "@gloups/client/Outbox";
import { Draft } from "@gloups/client/Write";
import { AddShoppingItem } from "@gloups/domain/Kitchen/AddShoppingItem.command";
import { PersonId } from "@gloups/domain/Person.id";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

export const newId = Effect.sync(() => SecureRandom.uuidV4Unsafe());

/** The phone could not store it, so nothing was kept. */
export const NotKept = Schema.TaggedStruct("NotKept", {});
export const notKept = NotKept.make({});

/**
 * Keeps the writes of one gesture, in order, network or not. They show at once
 * from `Waiting`, and all of them are kept even if the screen closes.
 */
export class KeepAll extends Command.Service<KeepAll>()("shopping/KeepAll", {
  args: { drafts: Schema.Array(Draft) },
  error: NotKept,
  success: Schema.Void,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Outbox,
      ({ add }) =>
        ({ drafts }) =>
          Effect.forEach(
            drafts,
            (draft) => Effect.flatMap(newId, (id) => add(draft, id)),
            { concurrency: 1, discard: true }
          ).pipe(
            Effect.mapError(() => notKept),
            Effect.uninterruptible
          )
    )
  );
}

/** Adds what was typed to the list. */
export class AddLine extends Command.Service<AddLine>()("shopping/AddLine", {
  args: { person: PersonId, name: AddShoppingItem.fields.name },
  error: NotKept,
  success: Schema.Void,
}) {
  static readonly layer = this.toLayer(
    Effect.map(Outbox, ({ add }) =>
      Effect.fnUntraced(
        function* ({ name, person }) {
          const itemId = yield* newId;
          const commandId = yield* newId;
          const write = AddShoppingItem.make({
            itemId,
            name,
            person,
            quantity: null,
          });

          yield* add({ write }, commandId);
        },
        Effect.mapError(() => notKept),
        Effect.uninterruptible
      )
    )
  );
}

/** What every page that writes on the list needs. */
export const layer = Layer.merge(KeepAll.layer, AddLine.layer);
