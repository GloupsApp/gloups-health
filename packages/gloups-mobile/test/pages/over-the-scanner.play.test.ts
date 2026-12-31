import { layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";
import { afterEach, beforeEach, vi } from "vitest";

import { phone } from "../app-on-phone.ts";
import { said, using } from "../session/person.ts";

const camera = Locator.tag("expo:ExpoCamera");

const granted = () => Promise.resolve({ granted: true });

beforeEach(() => {
  vi.stubGlobal("expo", {
    modules: {
      ExpoCamera: {
        getCameraPermissionsAsync: granted,
        requestCameraPermissionsAsync: granted,
      },
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

layer(phone({ os: "android" }), { buildPerTest: true })("the scanner", (it) => {
  it.effect("lets a link open a page over it, and reads nothing behind", () =>
    Effect.gen(function* () {
      const { finds, open, play, press, sees } = yield* using;
      yield* open("scanner");
      yield* finds(camera);

      yield* open("settings/profile");
      yield* sees("account.profile.pace");
      yield* play.expect(Locator.text(said("common.unavailable"))).toBeAbsent();
      yield* play.expect(camera).toBeAbsent();

      yield* press("common.close");
      yield* finds(camera);
    })
  );
});
