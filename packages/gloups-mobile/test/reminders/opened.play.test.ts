import { layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { TestHost } from "effect/ui/testing";

import * as Notifications from "../../src/native/services/Notifications.ts";
import * as Opened from "../../src/reminders/opened.ts";
import { app, phone, sheets } from "../app-on-phone.ts";
import { labelled, withProp } from "../kit/bench.ts";

const camera = withProp("stackPresentation")("fullScreenModal");

for (const os of ["ios", "android"] as const) {
  layer(phone({ os }), { buildPerTest: true })(
    `a tapped reminder on ${os}`,
    (it) => {
      it.effect("opens its place over the tabs, once the app is drawn", () =>
        Effect.gen(function* () {
          const taps = yield* Queue.unbounded<string>();
          // The one that started the app.
          yield* Queue.offer(taps, "/camera");
          const { play } = yield* app;
          yield* Layer.build(
            Opened.layer.pipe(
              Layer.provide(
                Notifications.layerTest({ opened: Stream.fromQueue(taps) })
              )
            )
          );
          yield* TestHost.settle;
          yield* play.expect(camera).toHaveCount(1);
          yield* play.expect(labelled("Ajouter un repas")).toExist();

          yield* Queue.offer(taps, "/courses");
          yield* TestHost.settle;
          yield* play.expect(sheets).toHaveCount(2);
        })
      );

      it.effect("opens nowhere else, whatever it carries", () =>
        Effect.gen(function* () {
          const { play } = yield* app;
          yield* Layer.build(
            Opened.layer.pipe(
              Layer.provide(
                Notifications.layerTest({
                  opened: Stream.make("/settings/agents", "https://a.test", ""),
                })
              )
            )
          );
          yield* TestHost.settle;
          yield* play.expect(sheets).toHaveCount(0);
        })
      );
    }
  );
}
