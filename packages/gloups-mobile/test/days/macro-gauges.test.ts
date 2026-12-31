import { layer } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { MacroGauges } from "../../src/days/components/MacroGauges.ts";
import { benchIn, labelled, phone, say } from "../kit/bench.ts";
import { summary } from "./fixtures.ts";

layer(phone)("the gauges of the macros", (it) => {
  it.effect.each([
    ["en", 0, "Fat, 0 grams of 44"],
    ["en", 1, "Fat, 1 gram of 44"],
    ["en", 45, "Fat, 45 grams of 44, over"],
    ["fr", 0, "Lipides, 0 gramme sur 44"],
    ["fr", 1, "Lipides, 1 gramme sur 44"],
    ["fr", 2, "Lipides, 2 grammes sur 44"],
  ] as const)("in %s, %d is heard as it is said", ([language, eaten, words]) =>
    Effect.gen(function* () {
      const { play } = yield* benchIn({ language })((h) =>
        MacroGauges(h, {
          onMacro: say,
          summary: { ...summary, fat: { consumedG: eaten, targetG: 44 } },
        })
      );

      yield* play.expect(labelled(words)).toExist();
    })
  );
});
