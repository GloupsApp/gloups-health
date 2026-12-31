import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";

import { GoogleButton } from "../../src/session/components/GoogleButton.ts";
import { bench, labelled, phone, say } from "../kit/bench.ts";

const words = "Continue with Google";

layer(phone, { buildPerTest: true })("Google's button", (it) => {
  it.effect("says what Google asks it to, and signs in on a press", () =>
    Effect.gen(function* () {
      const { play, press, said } = yield* bench((h) =>
        GoogleButton(h, {
          disabled: false,
          loading: false,
          onPress: say("pressed"),
        })
      );
      yield* play.expect(Locator.text(words)).toExist();
      yield* press(words);

      expect(said()).toStrictEqual(["pressed"]);
    })
  );

  it.effect("shows that it is busy, and takes no second press", () =>
    Effect.gen(function* () {
      const { props } = yield* bench((h) =>
        GoogleButton(h, {
          disabled: false,
          loading: true,
          onPress: say("pressed"),
        })
      );

      expect(props(labelled(words))).toMatchObject({
        accessibilityState: { busy: true, disabled: true },
      });
    })
  );
});
