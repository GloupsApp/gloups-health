import { newId, NotKept, Outbox } from "@gloups/client/Outbox";
import { AddShoppingItem } from "@gloups/domain/Kitchen/AddShoppingItem.command";
import { PersonId } from "@gloups/domain/Person.id";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

/** Adds what was typed to the list. */
export class AddLine extends Command.Service<AddLine>()("shopping/AddLine", {
  args: { person: PersonId, name: AddShoppingItem.fields.name },
  error: NotKept,
  success: Schema.Void,
}) {}

export const AddLineLive = AddLine.toLayer(
  Effect.map(Outbox, ({ add }) =>
    Effect.fnUntraced(function* ({ name, person }) {
      const itemId = yield* newId;
      const write = AddShoppingItem.make({
        itemId,
        name,
        person,
        quantity: null,
      });

      yield* add({ write });
    })
  )
);
