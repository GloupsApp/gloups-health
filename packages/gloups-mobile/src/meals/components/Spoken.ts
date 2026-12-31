import * as AccessibilityInfo from "@effect/ui-native/kit/AccessibilityInfo";
import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

/**
 * Says what the screen shows from now on, for whoever cannot see it change.
 * Give it the words as `key`: it speaks once, as it is drawn.
 */
export const Spoken = Native.component({
  name: "Spoken",
  props: Schema.Struct({ words: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: ($) =>
    $.set(null).run(
      AccessibilityInfo.Announce.make({
        announcement: $.props.words,
      }).pipe(Command.asNoop)
    ),
  update: ($) => $.model,
  view: (h) => h.view,
});
