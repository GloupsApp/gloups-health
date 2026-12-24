import { expect, layer } from "@effect/vitest";
import { emptyDay } from "@gloups/domain/Day/Day.state";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import { TestHost } from "effect/ui/testing";

import * as Locales from "../../src/native/services/Locales.ts";
import * as Notifications from "../../src/native/services/Notifications.ts";
import * as Storage from "../../src/native/services/Storage.ts";
import * as ReminderCommands from "../../src/reminders/commands.ts";
import { RemindersOffer } from "../../src/reminders/components/RemindersOffer.ts";
import { Reminders, RemindersLive } from "../../src/reminders/Reminders.ts";
import { written } from "../days/locate.ts";
import {
  bench,
  benchIn,
  labelled,
  phone as benchPhone,
  say,
} from "../kit/bench.ts";
import { answers, date, now } from "../sync/journal.ts";

const phone = (options: Notifications.TestNotifications) =>
  ReminderCommands.layer.pipe(
    Layer.provideMerge(RemindersLive),
    Layer.provideMerge(
      Layer.mergeAll(
        Notifications.layerTest(options),
        Locales.layerTest([]),
        Storage.layerMemory,
        benchPhone
      )
    )
  );

const stored = (key: string) =>
  KeyValueStore.KeyValueStore.use((store) => store.get(key));
const offered = stored("gloups.reminders.offered");

/** On a tab one leaves and comes back to by turns. */
const card = Effect.gen(function* () {
  const drawn = yield* bench((h, said) => [
    h.view.prop("accessibilityLabel", "Tab").on("press", () => say("tab")),
    RemindersOffer(h, { props: { now, onScreen: said.length % 2 === 0 } }),
  ]);
  yield* TestHost.settle;

  return drawn;
});

const scheduled = new Map<string, Notifications.Reminder>();

layer(phone({ permission: "askable", answer: "granted", scheduled }), {
  buildPerTest: true,
})("the offer of the reminders", (it) => {
  it.effect("turns them on from a press, and is not made twice", () =>
    Effect.gen(function* () {
      scheduled.clear();
      yield* Reminders.use(({ sync }) =>
        sync({ date, day: emptyDay, shopping: [] })
      );
      const { play, press } = yield* card;
      yield* play.expect(labelled("Continue")).toExist();
      yield* press("Continue");
      yield* TestHost.settle;

      yield* play.expect(labelled("Continue")).toHaveCount(0);
      yield* offered.pipe(answers("yes"));
      yield* stored("gloups.reminders").pipe(answers("on"));
      expect([...scheduled.keys()]).toStrictEqual(["gloups.reminder.journal"]);

      const again = yield* card;
      yield* again.play.expect(labelled("Continue")).toHaveCount(0);
    })
  );

  it.effect.each([
    ["en-US", "5:40 PM", "8:30 PM"],
    // An English phone that shows 24 hours.
    ["en-GB", "17:40", "20:30"],
  ] as const)(
    "says when they ring as a phone in %s does",
    ([locale, shopping, nothing]) =>
      Effect.gen(function* () {
        const { play } = yield* benchIn({ locale })((h) =>
          RemindersOffer(h, { props: { now, onScreen: true } })
        );
        yield* TestHost.settle;
        yield* play
          .expect(
            written(
              `${shopping}: groceries for dinner. ${nothing}: if nothing is logged.`
            )
          )
          .toExist();
      })
  );

  it.effect("goes away with the tab, and the phone is asked nothing", () =>
    Effect.gen(function* () {
      const { play, press } = yield* card;
      yield* play.expect(labelled("Continue")).toExist();
      yield* play.expect(labelled("Later")).toHaveCount(0);
      yield* press("Tab");
      yield* TestHost.settle;
      yield* offered.pipe(answers("later"));
      yield* press("Tab");
      yield* TestHost.settle;

      yield* play.expect(labelled("Continue")).toHaveCount(0);
      yield* stored("gloups.reminders").pipe(answers(undefined));
    })
  );

  it.effect("is not made to someone who chose in the settings", () =>
    Effect.gen(function* () {
      yield* Reminders.use(({ turnOff }) => turnOff);
      const { play } = yield* card;
      yield* play.expect(labelled("Continue")).toHaveCount(0);
    })
  );

  it.effect("is taken back from someone who went to choose there", () =>
    Effect.gen(function* () {
      const { play, press } = yield* card;
      yield* play.expect(labelled("Continue")).toExist();
      yield* press("Tab");
      yield* Reminders.use(({ turnOn }) => turnOn);
      yield* press("Tab");
      yield* TestHost.settle;
      yield* play.expect(labelled("Continue")).toHaveCount(0);
    })
  );
});

layer(phone({ permission: "blocked" }), { buildPerTest: true })(
  "the offer, on a phone that no longer asks",
  (it) => {
    it.effect("is not made: the settings alone could answer it", () =>
      Effect.gen(function* () {
        const { play } = yield* card;
        yield* play.expect(labelled("Continue")).toHaveCount(0);
      })
    );
  }
);
