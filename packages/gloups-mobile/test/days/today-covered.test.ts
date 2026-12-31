import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { vi } from "vitest";

import { makeRoom } from "../../src/kit/motion.ts";
import { profiled } from "../sync/journal.ts";
import { tabOn } from "./journal-page.ts";
import { called } from "./locate.ts";
import { elsewhere, launch, world } from "./signed-in.ts";

vi.mock(import("../../src/kit/motion.ts"), { spy: true });

layer(world, { buildPerTest: true })("a meal that arrives", (it) => {
  for (const onScreen of [true, false]) {
    it.effect(
      onScreen
        ? "has the others make room"
        : "moves nothing of the screen that is over the tabs",
      () =>
        Effect.gen(function* () {
          const phone = yield* launch;
          yield* profiled();
          yield* elsewhere({ mealId: "m-1" });
          const { shows } = yield* phone.open(tabOn({ ...phone, onScreen }));
          yield* shows(called(/^Rice, 130 calories/u));
          vi.mocked(makeRoom).mockClear();

          yield* elsewhere({ mealId: "m-2", title: "Soup" });
          yield* shows(called(/^Soup, 130 calories/u));
          expect(vi.mocked(makeRoom).mock.calls.length > 0).toBe(onScreen);
        })
    );
  }
});
