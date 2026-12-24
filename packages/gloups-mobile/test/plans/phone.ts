// A page of the kitchen on a phone Sam is signed in on, over the whole journal.
import type * as Native from "@effect/ui-native/Native";
import { TestDevice } from "@effect/ui-native/testing";
import { expect } from "@effect/vitest";
import { Outbox } from "@gloups/client/Outbox";
import type { Draft } from "@gloups/client/Write";
import { Cooking } from "@gloups/domain/Kitchen/Cooking.aggregate";
import { KitchenRun } from "@gloups/domain/Kitchen/KitchenRun.aggregate";
import { KitchenRunId } from "@gloups/domain/Kitchen/KitchenRun.id";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import { isTagged } from "effect/Predicate";
import * as TestClock from "effect/testing/TestClock";
import * as Router from "effect/ui/Router";
import { type Locator, TestHost } from "effect/ui/testing";

import type { Surroundings } from "../../src/ambient/components/Ambient.ts";
import type { Look } from "../../src/kit/theme.ts";
import * as Haptics from "../../src/native/services/Haptics.ts";
import * as KeepAwake from "../../src/native/services/KeepAwake.ts";
import { SignedIn } from "../../src/session/components/SignedIn.ts";
import {
  type bench,
  benchIn,
  phone as benchPhone,
  type Said,
} from "../kit/bench.ts";
import { makePhone, now, sam } from "../sync/journal.ts";
import { kitchen } from "./kitchen.ts";

/** What the phone did: the screens it went to, and what the hand felt. */
export interface Trace {
  readonly went: unknown[];
  readonly felt: Haptics.Haptic[];
  readonly awake: { count: number };
}

const router = ({ went }: Trace) =>
  Layer.mergeAll(
    Router.Push.toLayer(({ route }) =>
      Effect.sync(() => {
        went.push(route);

        return "navigated" as const;
      })
    ),
    Router.Replace.toLayer(({ route }) =>
      Effect.sync(() => {
        went.push(["replaced", route]);

        return "navigated" as const;
      })
    ),
    Router.Back.toLayer(() =>
      Effect.sync(() => {
        went.push("back");

        return "navigated" as const;
      })
    )
  );

/** The journal, and a screen to draw on. */
export const layer = kitchen.pipe(Layer.provideMerge(benchPhone));

export const makeKitchen = Effect.gen(function* () {
  yield* TestClock.setTime(now);
  const device = yield* makePhone;
  const trace: Trace = { awake: { count: 0 }, felt: [], went: [] };
  const app = Layer.mergeAll(
    device.app(),
    router(trace),
    Haptics.layerTest(trace.felt),
    KeepAwake.layerTest(trace.awake)
  );
  /** All the pages of one launch share it. */
  const services = yield* Layer.build(app);

  /** Draws a page, signed in. Its scope is the time it is on the screen. */
  const open = <R>(
    page: (h: Look<Said>) => Native.NoTextInput<Said, R>,
    around: Partial<Surroundings> = {}
  ) =>
    benchIn(around)((h) =>
      SignedIn(h, {
        props: { person: sam },
        view: () => h.view.children(page(h)),
      })
    ).pipe(Effect.provideContext(services));

  /** What the person did before, from any screen. */
  const did = (...drafts: readonly Draft[]) =>
    Outbox.use(({ add }) =>
      Effect.forEach(
        drafts,
        (draft, at) => add(draft, `before-${trace.went.length}-${at}`),
        { concurrency: 1, discard: true }
      )
    ).pipe(Effect.provideContext(services));

  return { ...device, ...trace, did, open, services };
});

type Drawn = Effect.Success<ReturnType<typeof bench>>;

/**
 * Waits for the screen to show it. The journal is in this process, but it
 * answers when it can.
 */
export const shows = Effect.fnUntraced(function* (
  { play }: Pick<Drawn, "play">,
  locator: Locator.Locator
) {
  for (let turn = 0; turn < 200; turn += 1) {
    const seen = yield* Effect.exit(play.expect(locator).toExist());

    if (Exit.isSuccess(seen)) {
      return;
    }

    yield* TestClock.withLive(Effect.sleep("10 millis"));
    yield* TestHost.settle;
  }

  yield* play.expect(locator).toExist();
});

/** Waits until it is true: what goes on by itself has no end to wait for. */
export const holds = Effect.fnUntraced(function* (check: () => void) {
  for (let turn = 0; turn < 200; turn += 1) {
    const seen = yield* Effect.exit(Effect.sync(check));

    if (Exit.isSuccess(seen)) {
      return;
    }

    yield* TestClock.withLive(Effect.sleep("10 millis"));
    yield* TestHost.settle;
  }

  expect(check).not.toThrow();
});

/** What the kitchen was asked for, in order. */
export const wishes = Effect.gen(function* () {
  const { runs } = yield* Cooking.use((cookings) => cookings.get(sam));
  const states = yield* Effect.forEach(
    runs,
    (run) => KitchenRun.use((all) => all.get(KitchenRunId.make(run))),
    { concurrency: 1 }
  );

  return Arr.map(states, ({ wish }) => wish);
});

/** Answers the dialog that is open with one of its buttons. */
export const answer = Effect.fnUntraced(function* (button: string) {
  const device = yield* TestDevice.TestDevice;
  device.answerAlert(button);
  yield* TestHost.settle;
});

/** The titles of the dialogs shown so far. */
export const alerts = Effect.map(TestDevice.TestDevice, (device) =>
  Arr.flatMap(device.log(), (entry) =>
    isTagged(entry, "Alert") ? [entry.title] : []
  )
);
