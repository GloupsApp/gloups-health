import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";

import type { Look } from "../../src/kit/theme.ts";
import { WeightPage } from "../../src/pages/weight.ts";
import { AppRoute } from "../../src/routes.ts";
import { Road } from "../../src/weights/components/Road.ts";
import {
  bench,
  labelled,
  phone as benchPhone,
  withProp,
} from "../kit/bench.ts";
import { makePhone } from "../sync/journal.ts";
import { now, plain, reportOf } from "./reports.ts";
import { onPage, phone, weighed } from "./session.ts";

const page = (h: Look<never>) => WeightPage(h, {});

layer(phone, { buildPerTest: true })("the weight in full", (it) => {
  it.effect("shows the curve and the road, and leads to the target", () =>
    onPage(page, { seed: weighed(28) }, ({ play, shows, tap, visited }) =>
      Effect.gen(function* () {
        yield* shows(withProp("role")("slider"));
        const words = plain(play.root.text());

        expect(words).toContain("The path\u22121.9 of 5 kg");
        expect(words).toContain("Target weight70 kg");
        expect(words).toContain("Around February 4, at \u22120.5 kg a week.");
        yield* tap("Target weight 70 kilos");
        yield* tap("Calculations and sources");
        yield* tap("Close");
        expect(visited()).toMatchObject([
          AppRoute.Profile(),
          AppRoute.Sources(),
          "back",
        ]);
      })
    )
  );

  it.effect("says when it cannot be read, and tries again when asked", () =>
    Effect.gen(function* () {
      const on = yield* makePhone;
      on.network.up = false;
      yield* onPage(page, { on, seed: weighed(28) }, ({ shows, tap }) =>
        Effect.gen(function* () {
          yield* shows(
            Locator.text(
              "No network. Your progress comes back with the connection."
            )
          );
          on.network.up = true;
          yield* tap("Try again");
          yield* shows(withProp("role")("slider"));
        })
      );
    })
  );
});

const target = { kg: 70, startDate: "2026-11-24", startKg: 75 };
const road = (over: Partial<ReturnType<typeof reportOf>>) =>
  Effect.map(
    bench((h) =>
      Road(h, {
        now,
        onProfile: { _tag: "Said", what: "profile" },
        report: { ...reportOf({ days: 28 }), ...over },
        target,
      })
    ),
    ({ play }) => play
  );
const trend = (kg: number) => ({ kg, rateErrorKg: 0.1, ratePerWeekKg: -0.5 });
const steps = (...reached: readonly (string | null)[]) =>
  Arr.map(reached, (reachedOn, index) => ({ kg: 74 - 2 * index, reachedOn }));

layer(benchPhone, { buildPerTest: true })("the road", (it) => {
  it.effect("says where it starts while nothing moved", () =>
    Effect.gen(function* () {
      const play = yield* road({ trend: trend(75.02) });

      expect(plain(play.root.text())).toContain("The path75 kg at the start");
      yield* play
        .expect(
          labelled("The path: 75 kilos at the start, aiming for 70 kilos.")
        )
        .toExist();
      yield* play.expect(Locator.text(/^Next step/u)).toBeAbsent();
    })
  );

  it.effect("tells the next step, and one passed this week", () =>
    Effect.gen(function* () {
      const play = yield* road({
        latestKg: 73.2,
        milestones: steps("2026-12-14", null),
        trend: trend(73.4),
      });
      const words = plain(play.root.text());

      expect(words).toContain("Next step: 72 kg, 1.4 kg to go.");
      expect(words).toContain("74 kg passed on December 14.");
    })
  );

  it.effect("waits for the average once a weigh-in is past the step", () =>
    Effect.gen(function* () {
      const play = yield* road({
        latestKg: 71.9,
        milestones: steps("2026-12-13", null),
        trend: trend(72.6),
      });
      const words = plain(play.root.text());

      expect(words).toContain("Your weigh-in passed 72 kg");
      expect(words).not.toContain("74 kg passed");
    })
  );
});
