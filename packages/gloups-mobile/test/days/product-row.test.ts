import { expect, layer } from "@effect/vitest";
import { app as colors } from "@gloups/ui/tokens";
import * as Effect from "effect/Effect";

import { ProductRow } from "../../src/days/components/ProductRow.ts";
import { biscuits } from "../catalogue/held.ts";
import { bench, phone, say } from "../kit/bench.ts";
import { written } from "./locate.ts";

const inkOf = (band: "bad" | "excellent") =>
  Effect.gen(function* () {
    const { props } = yield* bench((h) =>
      ProductRow(h, {
        onOpen: say("opened"),
        product: {
          ...biscuits,
          score: { band, basis: "nutrition", value: 80 } as never,
        },
      })
    );

    return props(written("80"));
  });

layer(phone, { buildPerTest: true })("a product in the journal", (it) => {
  it.effect("has a score that can be read on its colour", () =>
    Effect.gen(function* () {
      const { danger, onBand, onDanger } = colors.light;
      expect(danger).not.toBe(onDanger);
      const inks = yield* Effect.all([inkOf("excellent"), inkOf("bad")], {
        concurrency: 1,
      });
      expect(inks).toMatchObject([{ color: onBand }, { color: onDanger }]);
    })
  );
});
