// The coach's page on a phone, over the whole journal in this process, with a
// coach that says what the test has it say.
import * as InMemory from "@alchemy.run/domain/InMemory";
import { CoachActions } from "@gloups/domain/Ai/CoachActions";
import {
  type CoachEvent,
  type CoachRequest,
  CoachVoice,
} from "@gloups/domain/Ai/CoachVoice";
import type { Estimated } from "@gloups/domain/Ai/Estimation";
import { AiFailure } from "@gloups/domain/Ai/Failure";
import { MealReader } from "@gloups/domain/Ai/MealReader";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Gloups, GloupsHandlers } from "@gloups/domain/Gloups.model";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { Session } from "@gloups/domain/Session.middleware";
import { Silence } from "@gloups/domain/testing/silence";
import { Throttle } from "@gloups/domain/Throttle.middleware";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as Router from "effect/ui/Router";
import type { Locator } from "effect/ui/testing";

import { CoachPage } from "../../src/pages/coach.ts";
import { SignedIn } from "../../src/session/components/SignedIn.ts";
import { bench, labelled, phone as device } from "../kit/bench.ts";
import { makePhone, now, sam, setClock } from "../sync/journal.ts";

/** Something the coach does to the journal. */
type Gesture = (
  actions: CoachActions["Service"]
) => Effect.Effect<unknown, unknown>;

/** What the coach does next: a word, a gesture, or a breakdown. */
type Next = CoachEvent | { readonly does: Gesture } | { readonly fails: true };

const newRun = () => ({
  asked: [] as CoachRequest[],
  cut: 0,
  script: Effect.runSync(Queue.unbounded<Next>()),
  slow: Effect.void as Effect.Effect<void>,
});

/** The coach's side of the conversation, played by the test. */
export class Coach {
  private run = newRun();

  /** Forgets it all, for the journal of the next test. */
  readonly reset = () => {
    this.run = newRun();
  };

  /** What it was asked. */
  get asked(): readonly CoachRequest[] {
    return this.run.asked;
  }

  /** How many answers were stopped before their end. */
  get cut() {
    return this.run.cut;
  }

  /** Has the network keep each call until this ends. */
  readonly slowDown = (until: Effect.Effect<void>) => {
    this.run.slow = until;
  };

  readonly slow = Effect.suspend(() => this.run.slow);

  readonly plays = (...next: readonly Next[]) =>
    Effect.suspend(() => Queue.offerAll(this.run.script, next));

  /** Each journal keeps the run it began with: one a test left behind may still ask. */
  readonly layer = Layer.suspend(() => {
    const { run } = this;

    return Layer.succeed(CoachVoice, {
      answer: (request) => {
        run.asked.push(request);
        let isOver = false;

        return Stream.fromQueue(run.script).pipe(
          Stream.mapEffect((next) => {
            if ("does" in next) {
              return CoachActions.pipe(
                Effect.flatMap(next.does),
                Effect.orDie,
                Effect.as([])
              );
            }

            isOver = "fails" in next || Predicate.isTagged(next, "Answered");

            return "fails" in next
              ? AiFailure.make({ code: "ai_failed" })
              : Effect.succeed([next]);
          }),
          Stream.flattenIterable,
          Stream.takeUntil(({ _tag }) => _tag === "Answered"),
          Stream.ensuring(
            Effect.sync(() => {
              run.cut += isOver ? 0 : 1;
            })
          )
        );
      },
    });
  });
}

export const wrote = (text: string): CoachEvent => ({ _tag: "Wrote", text });
export const answered = (
  answer: { readonly text: string } & Partial<
    Extract<CoachEvent, { readonly _tag: "Answered" }>
  >
): CoachEvent => ({
  _tag: "Answered",
  lever: null,
  meals: [],
  plate: null,
  ...answer,
});

/** What anything told in words is read as. */
export const coffee: Estimated = {
  model: "a-model",
  estimation: {
    title: "Milky coffee",
    mealType: "snack",
    items: [
      {
        name: "Milky coffee",
        quantity: 200,
        unit: "ml",
        grams: 200,
        ciqualCode: null,
        hidden: false,
        kcal: 90,
        proteinG: 4,
        carbG: 8,
        fatG: 4,
        fiberG: 1,
        alcoholG: 0,
        alternatives: [],
        confidence: 0.8,
      },
    ],
    uncertainty: 0.1,
    notFood: false,
    scale: "",
  },
};

const reader = Layer.effect(
  MealReader,
  MealReader.pipe(
    Effect.map((silent) => ({
      ...silent,
      correction: () => Effect.succeed(coffee),
      text: () => Effect.succeed(coffee),
    }))
  )
);

/** The whole journal, where `coach` answers. */
const journal = (coach: Coach) =>
  GloupsApi.layerClientInProcess.pipe(
    Layer.provide([
      Layer.succeed(Session, (effect) =>
        Effect.provideService(effect, CurrentPerson, { personId: sam })
      ),
      Layer.succeed(Throttle, (effect) => Effect.andThen(coach.slow, effect)),
    ]),
    Layer.provideMerge(Gloups.layer(GloupsHandlers)),
    Layer.provide([
      // It keeps its rows in itself: each test needs one of its own.
      Layer.suspend(() => InMemory.make({ now: () => now }).layer),
      Layer.mergeAll(Silence, reader.pipe(Layer.provide(Silence)), coach.layer),
    ])
  );

export const visited: unknown[] = [];

/** A phone for the page, the journal, and where the page goes. */
export const world = (coach: Coach) =>
  Layer.mergeAll(
    journal(coach),
    Router.Push.toLayer(({ route }) =>
      Effect.sync(() => {
        visited.push(route);

        return "navigated" as const;
      })
    ),
    Router.Back.toLayer(
      Effect.succeed(() =>
        Effect.sync(() => {
          visited.push("back");

          return "navigated" as const;
        })
      )
    )
  ).pipe(Layer.provideMerge(device));

/** What a step looked for is not there. */
class NotYet extends Schema.TaggedError<
  NotYet,
  { readonly brand: unique symbol }
>()("NotYet", {
  cause: Schema.Defect(),
}) {}

/** The journal answers when it can. What is not there yet is a defect. */
export const sees = <E, R>(step: Effect.Effect<void, E, R>) =>
  step.pipe(
    Effect.catchDefect((cause) => NotYet.make({ cause })),
    Effect.retry({
      times: 300,
      while: () =>
        Effect.sleep("10 millis").pipe(TestClock.withLive, Effect.as(true)),
    }),
    Effect.orDie
  );

/** Opens the page as Sam. */
export const open = Effect.fnUntraced(function* (
  props: { readonly ask?: string } = {}
) {
  const drawn = yield* bench((h) =>
    SignedIn(h, {
      props: { person: sam },
      view: () => CoachPage(h, { props }),
    })
  );
  const { play, press } = drawn;
  const field = labelled("Your message to the coach");

  return {
    ...drawn,
    ask: (text: string) =>
      play
        .fire(field, "input", { value: text })
        .pipe(Effect.andThen(press("Send"))),
    field: () => play.root.get(field).props?.["value"],
    hides: (locator: Locator.Locator) =>
      sees(play.expect(locator).toBeAbsent()),
    shows: (locator: Locator.Locator) => sees(play.expect(locator).toExist()),
  };
});

/** A phone where it is eleven, in the time of the journal. */
export const elevenOClock = Effect.andThen(setClock, makePhone);
