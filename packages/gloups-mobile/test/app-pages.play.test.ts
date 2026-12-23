import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";
import { vi } from "vitest";

import { app, phone, sheets, topSheet } from "./app-on-phone.ts";
import { labelled } from "./kit/bench.ts";

// Hoisted with the mocks, which run before anything this file imports.
const { madePages } = vi.hoisted(() => ({
  madePages: () => import("./made-pages.ts").then(({ made }) => made),
}));

vi.mock("../src/pages/settings/profile.ts", madePages);
vi.mock("../src/pages/week.ts", madePages);
vi.mock("../src/pages/scanner.ts", madePages);

const touch = { x: 0, y: 0 };

layer(phone({ os: "ios" }), { buildPerTest: true })(
  "a page in the shell",
  (it) => {
    it.effect("holds its sheet while it has unsaved changes", () =>
      Effect.gen(function* () {
        const { open, play } = yield* app;
        yield* open("settings/profile");
        const held = () =>
          play.root.get(topSheet).props?.["preventNativeDismiss"];

        const dirty = held();
        yield* play.fire(topSheet, "nativeDismissCancelled", {
          dismissCount: 1,
        });
        yield* play.expect(sheets).toHaveCount(1);
        yield* play.fire(Locator.testId("save"), "press", touch);

        expect([dirty, held()]).toStrictEqual([true, false]);
      })
    );

    it.effect("that fails says so, and lets the person leave", () =>
      Effect.gen(function* () {
        const { open, play } = yield* app;
        yield* open("week");
        yield* play
          .expect(Locator.text(/^Cet écran n’a pas pu s’afficher/u))
          .toExist();

        yield* play.fire(labelled("Fermer"), "press", touch);
        yield* play.expect(sheets).toHaveCount(0);
      })
    );

    it.effect("fills the pile the bar shows, once for each product", () =>
      Effect.gen(function* () {
        const { open, play } = yield* app;
        yield* open("scanner");
        yield* play.fire(Locator.testId("scan"), "press", touch);
        yield* play.fire(Locator.testId("scan"), "press", touch);

        yield* play.expect(Locator.text("1 produit scanné")).toExist();
        yield* play.fire(labelled("Terminer la session"), "press", touch);
        yield* play.expect(labelled("Ajouter un repas")).toExist();
      })
    );
  }
);
