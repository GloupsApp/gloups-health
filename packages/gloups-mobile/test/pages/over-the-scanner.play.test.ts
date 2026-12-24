import { layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";

import { phone } from "../app-on-phone.ts";
import { said, using } from "../session/person.ts";

layer(phone({ os: "android" }), { buildPerTest: true })("the scanner", (it) => {
  it.effect("lets a link open a page over it", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      yield* sam.open("scanner");
      yield* sam.open("settings/profile");

      yield* sam.sees("account.profile.pace");
      yield* sam.play
        .expect(Locator.text(said("common.unavailable")))
        .toBeAbsent();
    })
  );
});
