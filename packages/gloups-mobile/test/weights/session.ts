// A page of the app for someone who is signed in, over the whole journal.
import "../native-views/react-native.ts";
import * as Native from "@effect/ui-native/Native";
import { Body } from "@gloups/domain/Body/Body.aggregate";
import { ProfileSaved } from "@gloups/domain/Body/SaveProfile.command";
import { WeighedIn } from "@gloups/domain/Body/WeighIn.command";
import { DAY_MS } from "@gloups/domain/rules/calendar";
import { turn } from "@gloups/domain/testing/turns";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import { type Locator, TestHost } from "effect/ui/testing";

import {
  Ambient,
  type Surroundings,
} from "../../src/ambient/components/Ambient.ts";
import type { Look } from "../../src/kit/theme.ts";
import { ToastHost } from "../../src/kit/ToastHost.ts";
import { Toasts } from "../../src/kit/Toasts.ts";
import * as Haptics from "../../src/native/services/Haptics.ts";
import * as HealthStore from "../../src/native/services/HealthStore.ts";
import { SignedIn } from "../../src/session/components/SignedIn.ts";
import { healthMealsLive } from "../../src/sync/HealthMeals.ts";
import { healthSyncLive } from "../../src/sync/HealthSync.ts";
import { benchIn, labelled, phone as benchPhone } from "../kit/bench.ts";
import {
  agree,
  inFront,
  journal,
  logging,
  makePhone,
  now,
  sam,
  setClock,
} from "../sync/journal.ts";
import { profile, readings } from "./reports.ts";

/** Where the pages went, `back` for the way out. */
const visited: unknown[] = [];

export const phone = Layer.mergeAll(
  journal().pipe(Layer.provideMerge(benchPhone)),
  Haptics.layerTest(),
  Router.Push.toLayer(({ route }) =>
    Effect.sync(() => {
      visited.push(route);

      return "navigated" as const;
    })
  ),
  Router.Back.toLayer(() =>
    Effect.sync(() => {
      visited.push("back");

      return "navigated" as const;
    })
  )
);

/** Sam said who they are that long ago. */
const described = (since: number) => ({
  at: DateTime.makeUnsafe(since),
  event: ProfileSaved.make({ profile }),
});

/** Sam said who they are, and never weighed in. */
export const unweighed = Body.use((bodies) =>
  bodies.import(sam, [described(now)], { commandId: "import:sam" })
);

/** Sam has weighed in each morning for `days` days, down to 73 kg or so. */
export const weighed = Effect.fnUntraced(function* (days: number) {
  const bodies = yield* Body;
  const since = now - (days - 1) * DAY_MS;
  yield* bodies.import(
    sam,
    [
      described(since),
      ...Arr.map(readings({ days }), ({ at, kg }) => ({
        at: DateTime.makeUnsafe(at),
        event: WeighedIn.make({ at, kg }),
      })),
    ],
    { commandId: "import:sam" }
  );
});

/** Has the phone's storage refuse what it is given from now on. */
export const breaks = (store: KeyValueStore.KeyValueStore) => {
  Object.assign(store, {
    set: () =>
      new KeyValueStore.KeyValueStoreError({ message: "full", method: "set" }),
  });
};

/** Lets go on what runs by itself: the journal answers when it can. */
const pass = Effect.gen(function* () {
  yield* TestClock.adjust("100 millis");
  yield* turn;
  yield* TestHost.settle;
});

/** Waits until `check` holds, for as long as the journal may take. */
const patiently = Effect.fnUntraced(function* <A, E, R>(
  check: Effect.Effect<A, E, R>
) {
  for (let tries = 0; tries < 200; tries += 1) {
    const exit = yield* Effect.exit(check);

    if (Exit.isSuccess(exit)) {
      return;
    }

    yield* pass;
  }

  yield* check;
});

/** What a test does with a page, once it is open. */
const toolsOf = (
  drawn: Effect.Success<ReturnType<ReturnType<typeof benchIn>>>
) => {
  const { play } = drawn;
  const shows = (locator: Locator.Locator) =>
    patiently(play.expect(locator).toExist());

  return {
    ...drawn,
    shows,
    /** The same for what goes. */
    hides: (locator: Locator.Locator) =>
      patiently(play.expect(locator).toBeAbsent()),
    /** Presses what is called this, once it is there. */
    tap: (label: string) =>
      labelled(label).pipe(shows, Effect.andThen(drawn.press(label))),
    type: (field: Locator.Locator, value: string) =>
      play.fire(field, "input", { value }),
    visited: () => [...visited],
  };
};

/**
 * Opens `page` for Sam, whose data `seed` puts in the journal, and hands it to
 * a test. Health is connected: `weights` is what it holds, and what Gloups
 * writes joins it.
 */
export const onPage = Effect.fnUntraced(function* <
  R,
  A,
  E,
  R2,
  SE = never,
  S = never,
>(
  page: (h: Look<never>) => Native.NoTextInput<never, R>,
  {
    around = {},
    on,
    seed,
    weights = [],
  }: {
    readonly around?: Partial<Surroundings>;
    /** A phone an earlier launch left things on. */
    readonly on?: Effect.Success<typeof makePhone>;
    readonly seed?: Effect.Effect<unknown, SE, S>;
    readonly weights?: HealthStore.WeightReading[];
  },
  test: (
    tools: ReturnType<typeof toolsOf> & {
      readonly held: Effect.Success<typeof makePhone>;
    }
  ) => Effect.Effect<A, E, R2>
) {
  visited.length = 0;

  // Later launches go on from where the one before was.
  if (on === undefined || seed !== undefined) {
    yield* setClock;
    yield* agree;
  }

  if (seed !== undefined) {
    yield* seed;
  }

  yield* inFront(true);
  const held = on ?? (yield* makePhone);
  yield* held.store.set("gloups.health.connected", "true");

  // Built once, for the page and for what the test itself asks of it.
  const session = yield* Layer.build(
    Layer.mergeAll(healthMealsLive(sam), healthSyncLive(sam), logging).pipe(
      Layer.provideMerge(held.app(HealthStore.layerTest({ weights })))
    )
  );
  const Session = Native.component({
    name: "Session",
    model: Schema.Null,
    message: Schema.Never,
    reads: { app: Ambient },
  })
    .make({
      init: () => null,
      update: ($) => $.model,
      view: (h) =>
        SignedIn(h, {
          props: { person: sam },
          view: () =>
            Toasts(h, {
              view: () =>
                h.view.style({ flex: 1 }).children(page(h), ToastHost(h, {})),
            }),
        }),
    })
    .pipe(Component.provide(Layer.succeedContext(session)));
  const drawn = yield* benchIn(around)((h) => Session(h, {}));

  return yield* test({ ...toolsOf(drawn), held }).pipe(
    Effect.provideContext(session)
  );
}, Effect.scoped);
