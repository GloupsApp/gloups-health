import * as Arr from "effect/Array";
import { identity } from "effect/Function";
import * as Schema from "effect/Schema";
import * as Component from "effect/ui/Component";

/**
 * Whether the screen on top holds changes the person would lose, so the app
 * can refuse the swipe that closes it. The page says so as it reads this:
 *
 *   reads: { unsaved: { provider: Unsaved, report: (model) => model.dirty } }
 *
 * It also holds a `Router.blocked` while it is dirty, which stops every other
 * way out and tells the page that someone tried to leave.
 */
export const Unsaved = Component.define({
  name: "Unsaved",
  model: Schema.Null,
  message: Schema.Never,
  shares: {
    value: ({ collected }) => Arr.some(collected, identity),
    collects: { schema: Schema.Boolean },
    schema: Schema.Boolean,
  },
}).make({ init: () => null, update: ($) => $.model });
