import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Locator } from "effect/ui/testing";

import { type Report, Telemetry } from "../src/telemetry/Telemetry.ts";
import { app, phone, soon, topSheet } from "./app-on-phone.ts";
import { labelled } from "./kit/bench.ts";
import { setClock } from "./sync/journal.ts";

const tracked: Report[] = [];

const screens = (...operations: readonly string[]) =>
  Arr.map(operations, (operation) => ({
    name: "screen",
    operation,
    outcome: "success",
  }));

const scrolls = Locator.tag("scroll");

/**
 * What draws over the scroll of a tab. iOS shrinks its bar with the first
 * scroll it finds, and a view that draws hides one a level too deep: a phone
 * alone shows it.
 */
const drawnOverScroll = (tab: Locator.Node): readonly unknown[] =>
  Arr.flatMap(tab.children ?? [], (child) =>
    child.tag === "scroll" ||
    Arr.isReadonlyArrayEmpty(Locator.all(child, scrolls))
      ? []
      : [
          ...Arr.fromNullishOr(child.props?.["backgroundColor"]),
          ...drawnOverScroll(child),
        ]
  );

const counting = Layer.sync(Telemetry, () => {
  tracked.length = 0;

  return {
    flush: Effect.void,
    track: (report) =>
      Effect.sync(() => {
        tracked.push(report);
      }),
  };
});

layer(Layer.merge(phone({ os: "ios" }), counting), { buildPerTest: true })(
  "the tabs",
  (it) => {
    it.effect("count each one that is opened, once", () =>
      Effect.gen(function* () {
        const { play } = yield* app;
        const select = (selectedScreenKey: string, provenance: number) =>
          play.fire(Locator.tag("rnsTabs"), "tabSelected", {
            provenance,
            selectedScreenKey,
          });

        yield* select("kitchen", 1);
        yield* select("kitchen", 2);
        yield* select("progress", 3);
        yield* select("settings", 4);
        yield* select("today", 5);

        expect(tracked).toStrictEqual(
          screens("home", "cuisine", "progress", "settings", "home")
        );
      })
    );

    it.effect("are left for today by a past day, which counts once", () =>
      Effect.gen(function* () {
        yield* setClock;
        const { open, play } = yield* app;
        const tabs = Locator.tag("rnsTabs");
        yield* play.fire(tabs, "tabSelected", {
          provenance: 1,
          selectedScreenKey: "progress",
        });
        yield* open("history");
        yield* open("day/2026-12-20");
        const toToday = labelled("Aller à aujourd'hui");
        yield* soon(play.expect(toToday).toExist());
        tracked.length = 0;
        yield* play.fire(toToday, "press", { x: 0, y: 0 });

        yield* soon(play.expect(toToday).toBeAbsent());
        yield* play.expect(Locator.tag("rnsScreen")).toHaveCount(1);
        expect(play.root.get(tabs).props?.["navStateRequest"]).toMatchObject({
          selectedScreenKey: "today",
        });
        expect(tracked).toStrictEqual(screens("home"));
      })
    );

    it.effect("each reach their scroll through nothing that draws", () =>
      Effect.gen(function* () {
        const { play } = yield* app;
        yield* soon(play.expect(scrolls).toHaveCount(4));

        expect(
          Arr.map(play.root.all(Locator.tag("rnsTabContent")), drawnOverScroll)
        ).toStrictEqual([[], [], [], []]);
      })
    );

    it.effect("count the one a closed screen uncovers", () =>
      Effect.gen(function* () {
        const { open, play } = yield* app;
        yield* play.fire(Locator.tag("rnsTabs"), "tabSelected", {
          provenance: 1,
          selectedScreenKey: "settings",
        });
        yield* open("week");
        yield* play.fire(topSheet, "dismissed", { dismissCount: 1 });

        expect(tracked).toStrictEqual(screens("home", "settings", "settings"));
      })
    );
  }
);
