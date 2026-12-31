import { expect, layer } from "@effect/vitest";
import type { MealType } from "@gloups/domain/rules/meal";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";

import { AbsentMoment } from "../../src/cards/AbsentMoment.ts";
import { benchIn, labelled, say } from "../kit/bench.ts";
import { phone } from "./phone.ts";

const missing = (
  props: { readonly fasted?: boolean; readonly date?: string } = {},
  moment: MealType = "dinner"
) =>
  benchIn({ language: "fr" })((h) =>
    AbsentMoment(h, {
      onEmit: { Said: ({ fasted }) => say(fasted) },
      props: { fasted: false, moment, ...props },
    })
  );

const visited: unknown[] = [];

layer(phone({ visited }), { buildPerTest: true })("a missing moment", (it) => {
  it.effect("is logged after all with the camera, on its own day", () =>
    Effect.gen(function* () {
      const today = yield* missing();
      yield* today.press("Noter le dîner");
      const past = yield* missing({ date: "2026-09-10" });
      yield* past.press("Noter le dîner");

      expect(visited).toMatchObject([
        { _tag: "Camera", search: {} },
        { _tag: "Camera", search: { date: "2026-09-10" } },
      ]);
      yield* today.play.expect(Locator.text("Pas de dîner noté")).toExist();
      yield* past.play.expect(Locator.text("Rien noté")).toExist();
    })
  );

  it.effect("is said to be skipped, and taken back", () =>
    Effect.gen(function* () {
      const drawn = yield* missing();
      yield* drawn.press("Je n'ai pas mangé");
      const skipped = yield* missing({ fasted: true }, "snack");
      yield* skipped.press("Annuler, collation sautée");

      expect([drawn.said(), skipped.said()]).toStrictEqual([[true], [false]]);
      yield* skipped.play.expect(labelled("Noter la collation")).toBeAbsent();
    })
  );

  it.effect("only offers to be logged on a past day", () =>
    Effect.gen(function* () {
      const drawn = yield* missing({ date: "2026-09-10" });
      const skipped = yield* missing({ date: "2026-09-10", fasted: true });

      yield* drawn.play.expect(labelled("Je n'ai pas mangé")).toBeAbsent();
      yield* skipped.play.expect(Locator.text("Dîner sauté")).toExist();
      yield* skipped.play.expect(Locator.text("Annuler")).toBeAbsent();
    })
  );
});
