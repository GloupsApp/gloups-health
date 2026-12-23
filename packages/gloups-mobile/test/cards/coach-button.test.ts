import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";

import { CoachButton } from "../../src/cards/CoachButton.ts";
import { benchIn } from "../kit/bench.ts";
import { phone } from "./phone.ts";

const visited: unknown[] = [];

layer(phone({ visited }), { buildPerTest: true })("the coach's face", (it) => {
  it.effect("goes to the coach", () =>
    Effect.gen(function* () {
      const drawn = yield* benchIn({ language: "fr" })((h) =>
        CoachButton(h, {})
      );
      yield* drawn.press("Coach");

      expect(visited).toMatchObject([{ _tag: "Coach" }]);
      yield* drawn.play.expect(Locator.tag("svgPath")).toExist();
    })
  );
});
