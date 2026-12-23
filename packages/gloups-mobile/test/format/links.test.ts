import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { TestHost } from "effect/ui/testing";

import { CONTACT_EMAIL, WriteTo } from "../../src/format/links.ts";

const writeToUs = Effect.suspend(
  () => WriteTo.make({ address: CONTACT_EMAIL, title: "Contact us" }).effect
);

for (const os of ["ios", "android"] as const) {
  layer(Layer.merge(TestHost.layer(), TestDevice.layer(os)))(os, (it) => {
    it.effect("writes to us, or shows where when no mail app can", () =>
      Effect.gen(function* () {
        const device = yield* TestDevice.TestDevice;

        yield* writeToUs;
        const opened = device.log();

        device.setOpenable(() => false);
        yield* Effect.forkChild(writeToUs);
        yield* TestHost.settle;
        const shown = device.log().at(-1);
        device.answerAlert("OK");

        expect(opened).toStrictEqual([
          { _tag: "OpenURL", url: "mailto:hello@gloups.app" },
        ]);

        expect(shown).toMatchObject({
          _tag: "Alert",
          message: "hello@gloups.app",
          title: "Contact us",
        });
      })
    );
  });
}
