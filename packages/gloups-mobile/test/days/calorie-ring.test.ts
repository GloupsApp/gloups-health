import { expect, layer } from "@effect/vitest";
import type { DaySummary } from "@gloups/domain/rules/day";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as TestClock from "effect/testing/TestClock";
import { Locator, TestHost } from "effect/ui/testing";

import { CelebrateLive, FeelHoldLive } from "../../src/days/commands.ts";
import { CalorieRing } from "../../src/days/components/CalorieRing.ts";
import * as Haptics from "../../src/native/services/Haptics.ts";
import * as Storage from "../../src/native/services/Storage.ts";
import { phone } from "../cards/phone.ts";
import { benchIn, say } from "../kit/bench.ts";
import { at, date, summary } from "./fixtures.ts";
import { called, written } from "./locate.ts";

const played: Haptics.Haptic[] = [];
const visited: unknown[] = [];

const device = Layer.merge(CelebrateLive, FeelHoldLive).pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      phone({ visited }),
      Storage.layerMemory,
      Haptics.layerTest(played)
    )
  )
);

const touch = { x: 0, y: 0 };

const ring = (day: Partial<DaySummary> = {}, readAt: number | null = null) =>
  Effect.gen(function* () {
    const drawn = yield* benchIn({ language: "fr", reduceMotion: true })((h) =>
      CalorieRing(h, {
        onEmit: {
          Hunger: ({ level }) => say(level),
          Meals: () => say("meals"),
        },
        props: { date, now: at(12), readAt, summary: { ...summary, ...day } },
      })
    );
    yield* TestHost.settle;

    return {
      ...drawn,
      press: (words: string) => drawn.play.fire(called(words), "press", touch),
    };
  });

const CELEBRATED = "gloups.ring.celebrated";
const celebrated = KeyValueStore.KeyValueStore.use((store) =>
  store.set(CELEBRATED, date)
);

/** The day no watch followed. */
const unwatched = {
  activeDoneKcal: 0,
  activeKcal: 0,
  movingKcal: 552,
  objectiveSource: "estimated",
  usualSource: "profile",
} as const;

layer(device, { buildPerTest: true })("the ring's card", (it) => {
  it.effect("celebrates the first raised ring of the day, and only that", () =>
    Effect.gen(function* () {
      played.length = 0;
      const earned = written("+80 cal");
      const first = yield* ring();
      // Said a second time while the ring celebrates.
      yield* first.play.expect(earned).toHaveCount(2);
      yield* TestClock.adjust("3 seconds");
      yield* TestHost.settle;
      yield* first.play.expect(earned).toHaveCount(1);

      const again = yield* ring();
      yield* again.play.expect(earned).toHaveCount(1);
      expect(played).toStrictEqual(["success"]);
    })
  );

  it.effect("shows what is left and the figures behind it", () =>
    Effect.gen(function* () {
      yield* celebrated;
      const { play } = yield* ring();

      for (const words of [
        "1 270",
        "cal restantes",
        "8 000 pas",
        "Plus actif que d'habitude",
      ]) {
        yield* play.expect(written(words)).toExist();
      }

      for (const label of [
        "320 calories bougées, 80 calories de plus à manger",
        "Objectif du jour, 2 420 calories. Ouvre le détail",
        "Mangé, 1 150 calories. Montre les repas",
        "Protéines, 68 grammes sur 130",
      ]) {
        yield* play.expect(called(label)).toExist();
      }

      yield* play.expect(written("Ta faim aujourd'hui ?")).toBeAbsent();
      yield* play.expect(written("Alcool")).toBeAbsent();
    })
  );

  it.effect("says a macro went past its target without colour", () =>
    Effect.gen(function* () {
      const { play } = yield* ring({
        protein: { consumedG: 152, targetG: 130 },
      });
      yield* play
        .expect(called("Protéines, 152 grammes sur 130, au-dessus"))
        .toExist();
    })
  );

  it.effect("says nothing of movement on a day no watch followed", () =>
    Effect.gen(function* () {
      const { play } = yield* ring({ ...unwatched, consumedKcal: 0 });
      yield* play.expect(written("Bougé")).toBeAbsent();
      yield* play.expect(written("cal à manger")).toExist();
      yield* play.expect(called("D'où vient ce chiffre ?")).toExist();
      // Under the figure, where the movement ring would be.
      yield* play.expect(written("8 000 pas")).toExist();
    })
  );

  it.effect("reads an old reading by the screen's clock", () =>
    Effect.gen(function* () {
      const { play } = yield* ring({}, at(10));
      yield* play.expect(written("lu il y a 2 h")).toExist();
      yield* play.expect(written("8 000 pas")).toBeAbsent();
    })
  );

  it.effect("says a day past the goal can still be a losing one", () =>
    Effect.gen(function* () {
      const { play } = yield* ring({
        budgetKcal: 1870,
        consumedKcal: 1990,
        remainingKcal: -120,
      });
      yield* play.expect(written("cal mangées")).toExist();
      yield* play.expect(written("cal restantes")).toBeAbsent();
      yield* play.expect(written("Toujours une journée de perte")).toExist();
      yield* play.expect(written("Encore 430 cal avant l'équilibre")).toExist();
    })
  );

  it.effect("counts alcohol outside the macros", () =>
    Effect.gen(function* () {
      const { play } = yield* ring({ alcoholG: 18.2 });
      yield* play.expect(written("hors macros")).toExist();
      yield* play.expect(written("127 cal")).toExist();
    })
  );

  it.effect("asks how hungry the day was, and passes the answer on", () =>
    Effect.gen(function* () {
      const drawn = yield* ring({ asksHunger: true });
      yield* drawn.press("Très faim");
      yield* drawn.press("Mangé, 1 150 calories. Montre les repas");

      expect(drawn.said()).toStrictEqual(["veryHungry", "meals"]);
    })
  );

  it.effect("opens where its figures come from", () =>
    Effect.gen(function* () {
      visited.length = 0;
      const { press } = yield* ring();
      yield* press("Plus actif que d'habitude");
      yield* press("Protéines, 68 grammes sur 130");

      expect(visited).toMatchObject([
        { _tag: "Activity" },
        { _tag: "Macro", params: { key: "protein" } },
      ]);
    })
  );

  it.effect("explains itself for as long as a finger holds it", () =>
    Effect.gen(function* () {
      yield* celebrated;
      played.length = 0;
      const { play } = yield* ring();
      const dial = Locator.make("the dial", (root) =>
        Arr.filter(
          Locator.elements(root),
          ({ props }) =>
            props?.["accessibilityHint"] ===
            "Ouvre le détail de ton objectif du jour"
        )
      );
      const peek = written("320 cal bougées, soit 80 cal de plus à manger.");
      yield* play.fire(dial, "longPress", touch);
      yield* play.expect(peek).toExist();
      yield* play.fire(dial, "pressOut", touch);
      yield* play.expect(peek).toBeAbsent();

      expect(played).toStrictEqual(["step"]);
    })
  );
});
