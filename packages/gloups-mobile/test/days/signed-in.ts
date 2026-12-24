// A page of the day on the phone of someone signed in, over the whole journal.
import type * as Native from "@effect/ui-native/Native";
import { Body } from "@gloups/domain/Body/Body.aggregate";
import { SaveProfile } from "@gloups/domain/Body/SaveProfile.command";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import type { LogMeal } from "@gloups/domain/Day/LogMeal.command";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as Router from "effect/ui/Router";
import { type Locator, TestHost } from "effect/ui/testing";

import type { Surroundings } from "../../src/ambient/components/Ambient.ts";
import { SearchNamesLive } from "../../src/catalogue/queries/SearchNames.ts";
import type { Look } from "../../src/kit/theme.ts";
import { ToastHost } from "../../src/kit/ToastHost.ts";
import { Toasts } from "../../src/kit/Toasts.ts";
import * as Haptics from "../../src/native/services/Haptics.ts";
import * as HealthStore from "../../src/native/services/HealthStore.ts";
import * as ReminderCommands from "../../src/reminders/commands.ts";
import { SignedIn } from "../../src/session/components/SignedIn.ts";
import { behindTheScreens } from "../../src/sync/behind.ts";
import { phone as cardsPhone } from "../cards/phone.ts";
import { biscuits, holding } from "../catalogue/held.ts";
import { benchIn, type Said } from "../kit/bench.ts";
import {
  eventually,
  journal,
  logged,
  logging,
  makePhone,
  sam,
  setClock,
} from "../sync/journal.ts";
import { called, firstOf } from "./locate.ts";

export const visited: unknown[] = [];

/** The journal, and a phone that notes where its pages go. */
export const world = Layer.mergeAll(
  journal(),
  cardsPhone({ visited }),
  Router.Back.toLayer(() =>
    Effect.sync(() => {
      visited.push("back");

      return "navigated" as const;
    })
  ),
  Router.Replace.toLayer(({ route }) =>
    Effect.sync(() => {
      visited.push({ replaced: route });

      return "navigated" as const;
    })
  )
);

const asSam = Effect.provideService(CurrentPerson, { personId: sam });

/** What the server learns from elsewhere, such as another phone. */
export const tell = (command: Parameters<Day["Service"]["send"]>[0]) =>
  Day.use((days) => days.send(command)).pipe(asSam);
export const elsewhere = (meal: Partial<LogMeal> & Pick<LogMeal, "mealId">) =>
  tell(logged(meal));

/** The same of what is known of the body. */
export const tellBody = (command: Parameters<Body["Service"]["send"]>[0]) =>
  Body.use((bodies) => bodies.send(command)).pipe(asSam);

/** Waits until the past days found are these: the server lists them after a while. */
export const remembered = (dates: readonly string[]) =>
  GloupsApi.Client.use((api) =>
    eventually(
      Effect.map(api.MealHistory({ words: null }), ({ entries }) =>
        Arr.map(entries, (day) => day.date)
      ),
      dates
    )
  );

/** Someone of 80 kilos who holds their weight. */
export const profiled = (said: Partial<SaveProfile["profile"]> = {}) =>
  tellBody(
    SaveProfile.make({
      person: sam,
      profile: {
        activityLevel: "light",
        birthYear: 1990,
        expecting: false,
        goal: "maintain",
        heightCm: 180,
        rateKgPerWeek: 0,
        sex: "male",
        skippedMoments: [],
        targetWeightKg: null,
        timeZone: "UTC",
        weightKg: 80,
        ...said,
      },
    })
  );

/** One launch of the app, on a phone it may have run on before, with all that goes on behind its pages. */
export const launchOn = Effect.fnUntraced(function* (
  phone: Effect.Success<typeof makePhone>
) {
  const app = yield* Layer.build(
    behindTheScreens({ person: sam, shopping: Stream.never }).pipe(
      Layer.merge(Layer.merge(SearchNamesLive, logging)),
      Layer.provideMerge(phone.app(HealthStore.layerTest())),
      Layer.provideMerge(
        ReminderCommands.layer.pipe(Layer.provideMerge(phone.launched))
      ),
      Layer.provideMerge(Layer.merge(Haptics.layerTest(), holding([biscuits])))
    )
  );
  const later = TestClock.withLive(Effect.sleep("10 millis"));

  /** Opens a page, in English and without motion unless said otherwise. */
  const open = Effect.fnUntraced(function* <R>(
    page: (h: Look<Said>) => Native.NoTextInput<Said, R>,
    around: Partial<Surroundings> = {}
  ) {
    const drawn = yield* benchIn({ reduceMotion: true, ...around })((h) =>
      Toasts(h, {
        view: () =>
          h.view.children(
            SignedIn(h, {
              props: { person: sam },
              view: () => h.view.children(page(h)),
            }),
            ToastHost(h, {})
          ),
      })
    );
    /** The journal answers when it can: an expectation is tried again. */
    const shows = (locator: Locator.Locator, count?: number) =>
      TestHost.settle.pipe(
        Effect.andThen(
          count === undefined
            ? drawn.play.expect(locator).toExist()
            : drawn.play.expect(locator).toHaveCount(count)
        ),
        // One that is not met is thrown.
        Effect.sandbox,
        Effect.retry({ times: 200, while: () => Effect.as(later, true) }),
        Effect.catch(Effect.failCause)
      );

    return {
      ...drawn,
      /** Presses it once it is there. */
      press: (words: string | RegExp) =>
        shows(called(words)).pipe(
          Effect.andThen(
            drawn.play.fire(firstOf(called(words)), "press", { x: 0, y: 0 })
          ),
          Effect.andThen(TestHost.settle)
        ),
      shows,
    };
  });

  /**
   * All that is kept for them. Provide it to the page, as the app does: what is
   * given to the test around it has queries of its own.
   */
  return { ...phone, app, kept: Layer.succeedContext(app), open, phone };
});

/**
 * The first one. It sets the clock: what the server knows before it is told
 * after this.
 */
export const launch = Effect.gen(function* () {
  yield* setClock;
  visited.length = 0;

  return yield* Effect.flatMap(makePhone, launchOn);
});
