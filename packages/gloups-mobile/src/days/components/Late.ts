import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as UiSchema from "effect/ui/UiSchema";

const Message = UiSchema.TaggedEnum({ Waited: {} });

const Wait = Command.make("Late.wait", {}, () =>
  Effect.as(Effect.sleep("3 seconds"), Message.Waited())
);

/**
 * Tells whether it has been drawn for a while. Draw it for as long as an
 * answer is awaited: `late` says the wait is worth a word, which each launch
 * and each short loss of the network is not.
 */
export const Late = Component.define({
  name: "Late",
  model: Schema.Struct({ late: Schema.Boolean }),
  message: Message,
}).make({
  init: ($) => $.set({ late: false }).run(Wait.make({})),
  update: { Waited: () => ({ late: true }) },
  parts: (_, { late }) => ({ late }),
});
