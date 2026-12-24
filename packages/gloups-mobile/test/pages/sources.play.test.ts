// The page of the sources, in the whole app, from each page that leads there.
import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import { Locator, TestHost } from "effect/ui/testing";

import { pageOf, SECTIONS } from "../../src/format/sources.ts";
import { phone, sheets, soon, topSheet } from "../app-on-phone.ts";
import { labelled } from "../kit/bench.ts";
import { said, using } from "../session/person.ts";
import { aMoment, setClock } from "../sync/journal.ts";

const touch = { x: 0, y: 0 };

/** On the sheet on top alone: the tabs under it have links of the same name. */
const onTop = (what: Locator.Locator) =>
  Locator.make("on the sheet on top", (root) =>
    Arr.flatMap(Locator.all(root, topSheet), (sheet) =>
      Arr.take(Locator.all(sheet, what), 1)
    )
  );
const link = labelled(said("details.sources.title"));
const page = onTop(Locator.text(said("details.sources.notMedical")));
const close = onTop(labelled(said("common.close")));

for (const os of ["ios", "android"] as const) {
  layer(phone({ os }), { buildPerTest: true })(
    `the sources, on ${os}`,
    (it) => {
      it.effect("open from the settings", () =>
        Effect.gen(function* () {
          const sam = yield* using;
          const entry = Locator.make("the entry", (root) =>
            Arr.filter(
              Locator.all(root, link),
              ({ props }) =>
                props?.["accessibilityHint"] ===
                said("home.settings.entries.sources.hint")
            )
          );
          yield* sam.finds(entry);
          yield* sam.play.fire(entry, "press", touch);
          yield* sam.finds(page);
        })
      );

      it.effect("open over each page that shows a figure", () =>
        Effect.gen(function* () {
          yield* setClock;
          const sam = yield* using;

          for (const [path, leave] of [
            ["activity", "common.close"],
            ["macro/protein", "common.close"],
            ["settings/profile", "common.cancel"],
            ["coach", "planning.coach.closeA11y"],
          ] as const) {
            yield* sam.open(path);
            yield* sam.finds(onTop(link));
            yield* sam.play.fire(onTop(link), "press", touch);
            yield* sam.finds(page);
            yield* sam.play.expect(sheets).toHaveCount(2);

            yield* sam.play.fire(close, "press", touch);
            yield* sam.finds(onTop(link));
            yield* sam.play.fire(onTop(labelled(said(leave))), "press", touch);
            yield* soon(sam.play.expect(sheets).toHaveCount(0));
          }
        })
      );

      it.effect("say every figure, and only what this phone can do", () =>
        Effect.gen(function* () {
          const sam = yield* using;
          yield* sam.open("sources");
          yield* sam.finds(page);

          for (const { figures } of SECTIONS) {
            for (const figure of figures) {
              const shown = sam.play.expect(Locator.text(figure.words("fr")));
              yield* figure.needsWatch && os === "android"
                ? shown.toBeAbsent()
                : shown.toExist();
            }
          }
        })
      );

      it.effect("open in the browser, and say where they lead", () =>
        Effect.gen(function* () {
          const sam = yield* using;
          yield* sam.open("sources");
          yield* sam.finds(page);
          const name = "OMS, Réduction de l'apport en sodium, sur who.int";
          yield* sam.finds(labelled(name));
          expect(sam.play.root.get(labelled(name)).props).toMatchObject({
            accessibilityHint: said("details.sources.linkHint"),
            role: "link",
          });

          yield* sam.presses(name);
          yield* TestHost.settle;
          expect(
            Arr.filter(sam.device.log(), Predicate.isTagged("OpenURL"))
          ).toMatchObject([
            { url: pageOf({ id: "whoSodium", language: "fr" }).url },
          ]);
        })
      );

      it.effect("stay open when the profile under them is saved", () =>
        Effect.gen(function* () {
          yield* setClock;
          const sam = yield* using;
          const saved = yield* Deferred.make<void>();
          sam.home.network.slow.set("SaveProfile", Deferred.await(saved));
          yield* sam.open("settings/profile");
          yield* sam.presses(said("account.profile.goals.gain"));
          yield* sam.press("common.save");
          yield* sam.play.fire(onTop(link), "press", touch);
          yield* sam.finds(page);

          yield* Deferred.succeed(saved, undefined);
          yield* aMoment;
          yield* sam.finds(page);
          yield* sam.play.expect(sheets).toHaveCount(2);

          // Nothing is left to save, so the profile goes once it is seen again.
          yield* sam.play.fire(close, "press", touch);
          yield* soon(sam.play.expect(sheets).toHaveCount(0));
          expect(
            Arr.filter(sam.device.log(), Predicate.isTagged("Alert"))
          ).toStrictEqual([]);
        })
      );

      it.effect("open over a profile being changed, which asks nothing", () =>
        Effect.gen(function* () {
          yield* setClock;
          const sam = yield* using;
          yield* sam.open("settings/profile");
          yield* sam.presses(said("account.profile.goals.gain"));
          yield* sam.play.fire(onTop(link), "press", touch);
          yield* sam.finds(page);
          // Native may close the sources: nothing there would be lost.
          const held =
            sam.play.root.get(topSheet).props?.["preventNativeDismiss"];
          yield* sam.play.fire(close, "press", touch);
          yield* sam.play.expect(sheets).toHaveCount(1);
          expect(
            Arr.filter(sam.device.log(), Predicate.isTagged("Alert"))
          ).toStrictEqual([]);

          // The changes are still there, and still held.
          yield* sam.press("common.cancel");
          yield* sam.answers("common.continue");
          yield* sam.play.expect(sheets).toHaveCount(1);
          expect(held).toBe(false);
        })
      );
    }
  );
}
