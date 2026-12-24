import { layer } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { Icon } from "../../src/kit/Icon.ts";
import { bench, phone, withProp } from "./bench.ts";

layer(phone, { buildPerTest: true })("a filled icon", (it) => {
  it.effect("keeps the lines that say what it is", () =>
    Effect.gen(function* () {
      const { play } = yield* bench(() =>
        Icon({ color: "#fff", name: "globe", solid: true })
      );

      // Without them, a filled globe is a disc.
      yield* play.expect(withProp("mask")("url(#cut)")).toExist();
    })
  );
});
