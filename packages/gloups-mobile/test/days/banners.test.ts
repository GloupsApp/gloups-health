import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import type { Entry, OutboxState } from "@gloups/client/Outbox";
import { SavedMe } from "@gloups/client/saved";
import { Waiting } from "@gloups/client/waiting";
import { newAccount } from "@gloups/domain/Account/Account.state";
import { EatPlanned } from "@gloups/domain/Day/EatPlanned.command";
import { NoteHunger } from "@gloups/domain/Day/NoteHunger.command";
import { PlanMeal } from "@gloups/domain/Day/PlanMeal.command";
import { StockUp } from "@gloups/domain/Kitchen/StockUp.command";
import { utcDay } from "@gloups/domain/rules/calendar";
import { planOf } from "@gloups/domain/rules/planned";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { TestHost } from "effect/ui/testing";

import {
  AcknowledgeDropped,
  ForgetWaiting,
  SendWaiting,
} from "../../src/days/commands.ts";
import { QuotaLink } from "../../src/days/components/QuotaLink.ts";
import { WaitingBanners } from "../../src/days/components/WaitingBanners.ts";
import { SignedIn } from "../../src/session/components/SignedIn.ts";
import { LegacyMeals, LostMeals } from "../../src/sync/LegacyQueue.ts";
import { phone } from "../cards/phone.ts";
import { bench } from "../kit/bench.ts";
import { date, logged, monday, sam } from "../sync/journal.ts";
import { at } from "./fixtures.ts";
import { called, written } from "./locate.ts";

const always = <A>(value: A) =>
  Stream.concat(Stream.succeed(value), Stream.never);

const entry = (
  commandId: string,
  write: Entry["draft"]["write"] = logged({ mealId: commandId })
): Entry => ({
  at: at(12),
  commandId,
  committed: null,
  draft: { write } as Entry["draft"],
  sent: false,
  tries: 0,
  uploaded: false,
  waitsUntil: null,
});
/** A dinner planned with no network, with what it took to make and eat it. */
const plan = planOf({ title: "Chili", totalKcal: 500 });
const dish = [
  entry("p-1", PlanMeal.make({ day: monday, mealType: "dinner", plan })),
  entry(
    "p-2",
    StockUp.make({
      batchId: null,
      lines: [],
      person: sam,
      plannedFor: { date, mealType: "dinner", title: "Chili" },
      weekId: null,
    })
  ),
  entry(
    "p-3",
    EatPlanned.make({
      dish: { batchId: null, title: "Chili" },
      eatenAt: at(19),
      from: monday,
      mealId: "m-9",
      mealType: "dinner",
      to: monday,
    })
  ),
];
const hunger = NoteHunger.make({ day: monday, level: "ok" });

const asked: unknown[] = [];
const ask = (what: unknown) =>
  Effect.sync(() => {
    asked.push(what);
  });

/** What the phone holds: of this build, and of the ones before. */
const banners = ({
  legacy = 0,
  lost = 0,
  ...outbox
}: Partial<OutboxState> & {
  readonly legacy?: number;
  readonly lost?: number;
}) =>
  Effect.gen(function* () {
    asked.length = 0;
    const drawn = yield* bench((h) => WaitingBanners(h, {}));
    yield* TestHost.settle;

    return {
      ...drawn,
      press: (words: string) =>
        drawn.press(words).pipe(Effect.andThen(TestHost.settle)),
    };
  }).pipe(
    Effect.provide([
      Waiting.toLayer(() =>
        always({
          dropped: [],
          entries: [],
          unread: [],
          unwanted: [],
          ...outbox,
        })
      ),
      LegacyMeals.toLayer(() => always(legacy)),
      LostMeals.toLayer(() => always(lost)),
      SendWaiting.toLayer(() => ask("send")),
      ForgetWaiting.toLayer(({ commandId }) => ask(commandId)),
      AcknowledgeDropped.toLayer(() => ask("got it")),
    ])
  );

layer(phone(), { buildPerTest: true })("what waits", (it) => {
  it.effect("counts the meals the server has not heard of, and only them", () =>
    Effect.gen(function* () {
      const landed = { ...entry("landed"), committed: [] };
      const { play, press } = yield* banners({
        entries: [landed, entry("c-0", hunger), entry("c-1"), entry("c-2")],
        legacy: 1,
      });
      yield* play.expect(written("3 meals waiting")).toExist();
      yield* press("Send now");

      const device = yield* TestDevice.TestDevice;
      yield* press("Forget this meal");
      device.answerAlert("Cancel");
      yield* TestHost.settle;
      yield* press("Forget this meal");
      device.answerAlert("Forget");
      yield* TestHost.settle;
      expect(asked).toStrictEqual(["send", "c-1"]);
    })
  );

  it.effect("says nothing of an answer that waits", () =>
    Effect.gen(function* () {
      const { play } = yield* banners({ entries: [entry("c-0", hunger)] });
      yield* play.expect(called("Send now")).toBeAbsent();
    })
  );

  it.effect("cannot give up a meal of an earlier build", () =>
    Effect.gen(function* () {
      const { play } = yield* banners({ legacy: 1 });
      yield* play.expect(written("1 meal waiting")).toExist();
      yield* play.expect(called("Forget this meal")).toBeAbsent();
    })
  );
});

layer(phone(), { buildPerTest: true })("what was dropped", (it) => {
  const says = Effect.fnUntraced(function* (
    held: Parameters<typeof banners>[0],
    words: readonly string[]
  ) {
    const { play } = yield* banners(held);
    yield* Effect.forEach(words, (one) => play.expect(written(one)).toExist(), {
      concurrency: 1,
    });
  });

  it.effect("is told by what it was, and why", () =>
    Effect.gen(function* () {
      yield* says({ dropped: [{ entry: entry("c-1"), reason: "Expired" }] }, [
        "A meal couldn't go out",
        "Offline for too long. Log it again.",
      ]);
      yield* says({ lost: 1 }, [
        "A meal couldn't go out",
        "Refused by the server. Log it again.",
      ]);
      yield* says(
        { dropped: [{ entry: entry("c-1"), reason: "Broken" }], lost: 2 },
        ["3 meals couldn't go out", "Log them again if they still count."]
      );
      yield* says(
        { dropped: [{ entry: entry("c-1", hunger), reason: "Expired" }] },
        [
          "A change couldn't go out",
          "Offline for too long. Make it again if it still counts.",
        ]
      );
      yield* says(
        {
          dropped: Arr.map(dish, (one) => ({ entry: one, reason: "NotYours" })),
        },
        ["A change couldn't go out"]
      );
      yield* says({ lost: 1, unread: [{}] }, [
        "2 changes couldn't go out",
        "Make them again if they still count.",
      ]);
    })
  );
});

const visited: unknown[] = [];

const link = (used: number, paid = false) =>
  Effect.gen(function* () {
    const drawn = yield* bench((h) =>
      SignedIn(h, {
        props: { person: sam },
        view: () => QuotaLink(h, { props: { now: at(12) } }),
      })
    );
    yield* TestHost.settle;

    return drawn;
  }).pipe(
    Effect.provide(
      SavedMe.toLayer(() =>
        always({
          cursor: 1,
          state: Option.some({
            ...newAccount,
            analyses: {
              ids: Arr.makeBy(used, String),
              on: utcDay(at(12)),
              wasted: 0,
            },
            plan: { ...newAccount.plan, paid },
          }),
        })
      )
    )
  );

layer(phone({ visited }), { buildPerTest: true })("the free plan", (it) => {
  it.effect("says what is left once that is one analysis or none", () =>
    Effect.gen(function* () {
      const plenty = yield* link(1);
      yield* plenty.play.expect(called(/See subscription$/u)).toBeAbsent();
      const paid = yield* link(3, true);
      yield* paid.play.expect(called(/See subscription$/u)).toBeAbsent();
      const one = yield* link(2);
      yield* one.play
        .expect(called("1 analysis left today. See subscription"))
        .toExist();
      const none = yield* link(3);
      yield* none.press(
        "No analyses left today, back tomorrow morning. See subscription"
      );
      expect(visited).toMatchObject([
        { _tag: "Paywall", search: { reason: "low" } },
      ]);
    })
  );
});
