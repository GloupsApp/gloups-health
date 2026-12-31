import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Renderer from "effect/ui/Renderer";

/** Give it to the scroll that `ScrollTo` moves: `h.scroll.ref(PAGE)`. */
export const PAGE = Native.ref("page");

/** Glides the page of the component that runs it. */
export const ScrollTo = Command.make(
  "days.scrollTo",
  { args: { y: Schema.Finite } },
  ({ y }) =>
    Effect.gen(function* () {
      const host = yield* Native.Host;
      const page = yield* Renderer.Refs.use((refs) => refs.lookup(PAGE));

      if (Option.isSome(page)) {
        host.scrollTo(page.value, 0, y, true);
      }

      return Component.noop;
    })
);
