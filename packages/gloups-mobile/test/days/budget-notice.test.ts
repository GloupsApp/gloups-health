import { expect, layer } from "@effect/vitest";
import { GloupsUI } from "@gloups/client/GloupsUI";
import type { Verdict } from "@gloups/domain/rules/body";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { TestHost } from "effect/ui/testing";

import { BudgetNotice } from "../../src/days/components/BudgetNotice.ts";
import { ToastHost } from "../../src/kit/ToastHost.ts";
import { Toasts } from "../../src/kit/Toasts.ts";
import { SignedIn } from "../../src/session/components/SignedIn.ts";
import { phone } from "../cards/phone.ts";
import { bench } from "../kit/bench.ts";
import { sam } from "../sync/journal.ts";
import { called, written } from "./locate.ts";

const visited: unknown[] = [];
const told: unknown[] = [];
const server = { up: true };

const answer = (what: string) =>
  Effect.suspend(() => {
    told.push(what);

    return server.up
      ? Effect.succeed({
          commandId: "c",
          commits: [],
          receipt: { stream: "Body/sam", version: 1 },
          reply: undefined,
        })
      : Effect.fail({ _tag: "Unknown" as const, commandId: "c" });
  });

const device = Layer.mergeAll(
  phone({ visited }),
  GloupsUI.UndoReview.toLayer(() => answer("undo")),
  GloupsUI.AcknowledgeReview.toLayer(() => answer("seen"))
);

const adjusted: Verdict = {
  askedKgPerWeek: -0.5,
  budgetKcal: 2000,
  daysLogged: 14,
  deltaKcal: -100,
  hungryDays: 0,
  observedKgPerWeek: -0.2,
  verdict: "adjusted",
  weighIns: 6,
};

const notice = (verdict: Partial<Verdict> = {}) =>
  Effect.gen(function* () {
    told.length = 0;
    visited.length = 0;
    const drawn = yield* bench((h) =>
      Toasts(h, {
        view: () =>
          h.view.children(
            SignedIn(h, {
              props: { person: sam },
              view: () =>
                BudgetNotice(h, {
                  props: { verdict: { ...adjusted, ...verdict } },
                }),
            }),
            ToastHost(h, {})
          ),
      })
    );

    return {
      ...drawn,
      press: (words: string) =>
        drawn.press(words).pipe(Effect.andThen(TestHost.settle)),
    };
  });

layer(device, { buildPerTest: true })("the notice of a review", (it) => {
  it.effect("says what moved and why, and gives it back in one press", () =>
    Effect.gen(function* () {
      server.up = true;
      const { play, press } = yield* notice();
      yield* play.expect(written("New daily goal: 2,000 cal")).toExist();
      yield* play
        .expect(written("You were losing 0.2 kg a week instead of 0.5."))
        .toExist();
      yield* press("Keep the old one");
      yield* play.expect(called("Got it")).toBeAbsent();
      expect(told).toStrictEqual(["undo"]);
    })
  );

  it.effect("is back, and says so, when nobody heard the answer", () =>
    Effect.gen(function* () {
      server.up = false;
      const { play, press } = yield* notice();
      yield* press("Got it");
      yield* play.expect(called("Got it")).toExist();
      yield* play
        .expect(written("The server didn't answer. Try again in a moment."))
        .toExist();
      expect(told).toStrictEqual(["seen"]);
    })
  );

  it.effect("offers a gentler pace where there is nothing to undo", () =>
    Effect.gen(function* () {
      const held = yield* notice({ hungryDays: 4, verdict: "held" });
      yield* held.play
        .expect(written("Daily goal unchanged: 2,000 cal"))
        .toExist();
      yield* held.play.expect(called("Keep the old one")).toBeAbsent();
      yield* held.press("Slow down");
      yield* held.press("Why");
      expect(visited).toMatchObject([
        { _tag: "Profile" },
        { _tag: "Activity" },
      ]);

      const thin = yield* notice({ verdict: "under_floor" });
      yield* thin.play.expect(written("You can eat up to 2,000 cal")).toExist();
      yield* thin.play.expect(called("Slow down")).toBeAbsent();
    })
  );
});
