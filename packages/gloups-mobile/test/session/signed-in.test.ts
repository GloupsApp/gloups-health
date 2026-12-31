import * as Native from "@effect/ui-native/Native";
import { layer } from "@effect/vitest";
import { PersonId } from "@gloups/domain/Person.id";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Locator } from "effect/ui/testing";

import { SignedIn } from "../../src/session/components/SignedIn.ts";
import { bench, phone } from "../kit/bench.ts";

const Page = Native.component({
  name: "Page",
  model: Schema.Null,
  message: Schema.Never,
  reads: { person: SignedIn },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => h.text.prop("testID", "who").children(h.reads.person),
});

layer(phone, { buildPerTest: true })("SignedIn", (it) => {
  it.effect("tells a page who is signed in", () =>
    Effect.gen(function* () {
      const { play } = yield* bench((h) =>
        SignedIn(h, {
          props: { person: PersonId.make("sam") },
          view: () => Page(h, {}),
        })
      );
      yield* play.expect(Locator.testId("who")).toHaveText("sam");
    })
  );
});
