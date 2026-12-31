import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";

import { SettingsRow } from "../../src/kit/SettingsRow.ts";
import { bench, benchIn, phone, say } from "./bench.ts";

layer(phone, { buildPerTest: true })("a row of the settings", (it) => {
  it.effect("keeps room for its name beside a long value", () =>
    Effect.gen(function* () {
      const drawn = yield* bench((h) =>
        SettingsRow(h, {
          label: "Language",
          onPress: say("pressed"),
          value: "Phone language",
        })
      );

      // In large text the value would leave its name one letter a line.
      expect(drawn.props(Locator.text("Phone language"))).toMatchObject({
        flexShrink: 1,
        maxWidth: "60%",
      });
    })
  );

  it.effect("writes the value under its name in large text", () =>
    Effect.gen(function* () {
      const drawn = yield* benchIn({ largeText: true })((h) =>
        SettingsRow(h, { label: "Language", value: "Phone language" })
      );

      expect(drawn.props(Locator.text("Phone language"))).not.toHaveProperty(
        "maxWidth"
      );
    })
  );
});
