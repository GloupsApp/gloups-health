// A phone someone is signed in on, over the whole journal, with a model that a
// test makes speak.
import * as InMemory from "@alchemy.run/domain/InMemory";
import type * as Native from "@effect/ui-native/Native";
import { expect } from "@effect/vitest";
import type { Estimation, EstimationItem } from "@gloups/domain/Ai/Estimation";
import { AiFailure } from "@gloups/domain/Ai/Failure";
import { MealReader } from "@gloups/domain/Ai/MealReader";
import type { Tip } from "@gloups/domain/Ai/TipAnswer";
import { TipWriter } from "@gloups/domain/Ai/TipWriter";
import type { Written } from "@gloups/domain/Ai/Written";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import type { LogMeal } from "@gloups/domain/Day/LogMeal.command";
import { Gloups, GloupsHandlers } from "@gloups/domain/Gloups.model";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import type { Food } from "@gloups/domain/rules/meal";
import { Session } from "@gloups/domain/Session.middleware";
import { Silence } from "@gloups/domain/testing/silence";
import { eventually } from "@gloups/domain/testing/turns";
import { Throttle } from "@gloups/domain/Throttle.middleware";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as Router from "effect/ui/Router";
import { Locator, TestHost } from "effect/ui/testing";

import { findPhotoLive } from "../../src/cards/FindPhoto.ts";
import { ReadProductLive } from "../../src/catalogue/queries/ReadProduct.ts";
import type { Look } from "../../src/kit/theme.ts";
import { ToastHost } from "../../src/kit/ToastHost.ts";
import { Toasts } from "../../src/kit/Toasts.ts";
import * as Haptics from "../../src/native/services/Haptics.ts";
import * as Photos from "../../src/native/services/Photos.ts";
import { SignedIn } from "../../src/session/components/SignedIn.ts";
import { biscuits, holding } from "../catalogue/held.ts";
import * as Bench from "../kit/bench.ts";
import {
  logged,
  logging,
  makePhone,
  monday,
  sam,
  setClock,
} from "../sync/journal.ts";

type Answer = Written<EstimationItem, Estimation>;

/** The model, which says of a plate what a test tells it to. */
export class Model {
  private readonly answers = Effect.runSync(
    Queue.unbounded<Answer | AiFailure>()
  );
  /** Each thing it was asked, in order. */
  readonly asked: string[] = [];
  /** What it proposes of a meal. */
  tips: readonly Tip[] = [];

  private readonly say = (answer: Answer | AiFailure) =>
    Effect.asVoid(Queue.offer(this.answers, answer));

  /** Names one food, and goes on. */
  readonly sees = (food: Food) =>
    this.say({ _tag: "Part", part: itemOf(food) });

  /** Ends with this meal. */
  readonly ends = ({
    foods,
    ...said
  }: Partial<Omit<Estimation, "items">> & {
    readonly foods: readonly Food[];
  }) =>
    this.say({
      _tag: "Done",
      model: "a-model",
      value: {
        items: Arr.map(foods, itemOf),
        mealType: "lunch",
        notFood: false,
        scale: "",
        title: "Chicken curry",
        uncertainty: 0.1,
        ...said,
      },
    });

  /** Ends with nothing. */
  readonly fails = (code: AiFailure["code"]) =>
    this.say(AiFailure.make({ code }));

  private readonly listen = (what: string): Stream.Stream<Answer, AiFailure> =>
    Stream.suspend(() => {
      this.asked.push(what);

      return Stream.fromQueue(this.answers).pipe(
        Stream.mapEffect((answer) =>
          Predicate.isTagged(answer, "AiFailure")
            ? Effect.fail(answer)
            : Effect.succeed(answer)
        ),
        Stream.takeUntil(Predicate.isTagged("Done"))
      );
    });

  private readonly whole = (what: string) =>
    this.listen(what).pipe(
      Stream.runLast,
      Effect.flatMap((last) =>
        Option.isSome(last) && Predicate.isTagged(last.value, "Done")
          ? Effect.succeed({
              estimation: last.value.value,
              model: last.value.model,
            })
          : Effect.never
      )
    );

  readonly layer = Layer.merge(
    Layer.succeed(MealReader, {
      correction: ({ correction }) => this.whole(`correct: ${correction}`),
      foods: ({ text }) =>
        Effect.map(this.whole(`more: ${text}`), ({ estimation }) =>
          Option.some(
            Arr.map(estimation.items, ({ hidden, name, ...portion }) => ({
              hidden,
              name,
              portion,
            }))
          )
        ),
      photo: ({ note }) => this.listen(`photo: ${note ?? ""}`),
      remembered: () => Effect.succeedNone,
      text: ({ text }) => this.whole(text),
    }),
    Layer.succeed(TipWriter, {
      write: () => Effect.sync(() => this.tips),
    })
  );
}

const itemOf = ({
  portion: { grams, ...portion },
  ...food
}: Food): EstimationItem => ({
  ...food,
  ...portion,
  alternatives: Arr.copy(food.alternatives),
  ciqualCode: null,
  grams: grams ?? 0,
});

const journal = (model: Model) =>
  GloupsApi.layerClientInProcess.pipe(
    Layer.provide([
      Layer.succeed(Session, (effect) =>
        Effect.provideService(effect, CurrentPerson, { personId: sam })
      ),
      Layer.succeed(Throttle, (effect) => effect),
    ]),
    Layer.provideMerge(Gloups.layer(GloupsHandlers)),
    Layer.provide([
      // The server's clock is the phone's, so that tomorrow comes for both.
      Layer.unwrap(
        Effect.clockWith((clock) =>
          Effect.sync(
            () =>
              InMemory.make({ now: () => clock.currentTimeMillisUnsafe() })
                .layer
          )
        )
      ),
      Layer.merge(Silence, model.layer),
    ])
  );

/** Every place a page goes to, in order. */
const router = (visited: unknown[]) => {
  const went = (to: unknown) =>
    Effect.sync(() => {
      visited.push(to);

      return "navigated" as const;
    });

  return Layer.mergeAll(
    Router.Back.toLayer(() => went("back")),
    Router.Push.toLayer(({ route }) => went(route)),
    Router.Replace.toLayer(({ route }) => went({ instead: route }))
  );
};

/** What a test holds of the phone, and of the world around it. */
const making = Effect.gen(function* () {
  yield* setClock;
  const phone = yield* makePhone;
  const model = new Model();
  const visited: unknown[] = [];
  const played: Haptics.Haptic[] = [];

  /** The app, signed in, over the journal. */
  const app = Layer.merge(ReadProductLive, logging).pipe(
    Layer.provideMerge(phone.app()),
    Layer.provideMerge(journal(model)),
    Layer.provideMerge(
      Layer.mergeAll(
        findPhotoLive({
          baseUrl: "https://api.example.test",
          token: Effect.succeed(null),
        }),
        Haptics.layerTest(played),
        holding([biscuits]),
        Photos.layerTest("file:///picked.jpg"),
        router(visited)
      )
    )
  );

  return { ...phone, app, model, played, visited };
});
export type OnPhone = Effect.Success<typeof making>;

/** Runs `body` in the app of someone signed in, on a phone of its own. */
export const onPhone = <A, E, R>(
  body: (on: OnPhone) => Effect.Effect<A, E, R>
) =>
  Effect.gen(function* () {
    const on = yield* making;

    return yield* body(on).pipe(Effect.provide(on.app));
  }).pipe(Effect.scoped, Effect.provide(Bench.phone));

/** What the server holds of the day. */
export const today = Day.use((days) => days.get(monday));

/** The first of the meals there, which the test put there. */
export const firstMeal = today.pipe(
  Effect.map(({ meals }) => Arr.head(meals)),
  Effect.flatMap(Effect.fromOption),
  Effect.orDie
);

/** The same, of what is being read. */
export const firstReading = today.pipe(
  Effect.map(({ reading }) => Arr.head(reading)),
  Effect.flatMap(Effect.fromOption),
  Effect.orDie
);

/** A meal that is there already, or comes from elsewhere. */
export const elsewhere = (meal: Partial<LogMeal> & Pick<LogMeal, "mealId">) =>
  Day.use((days) => days.send(logged(meal))).pipe(
    Effect.provideService(CurrentPerson, { personId: sam })
  );

type Around = Parameters<typeof Bench.benchIn>[0];

/** A page as the app hosts it: for someone signed in, under the toasts. */
export const openIn =
  (around: Around) =>
  <R>(page: (h: Look<Bench.Said>) => Native.NoTextInput<Bench.Said, R>) =>
    Effect.gen(function* () {
      const drawn = yield* Bench.benchIn(around)((h) =>
        SignedIn(h, {
          props: { person: sam },
          view: () =>
            Toasts(h, {
              view: () => h.view.children(page(h), ToastHost(h, {})),
            }),
        })
      );
      const { play } = drawn;

      return {
        ...drawn,
        /** Waits for something the journal brings: it answers when it can. */
        shows: (locator: Locator.Locator) =>
          TestHost.settle.pipe(
            // Any number of them will do.
            Effect.andThen(
              Effect.sync(() => {
                expect(
                  play.root.all(locator).length,
                  locator.description
                ).toBeGreaterThan(0);
              })
            ),
            eventually
          ),
      };
    });

export const open = openIn({});

/** Of several alike, the first one drawn. */
export const first = (of: Locator.Locator): Locator.Locator =>
  Locator.make("the first", (root) => Arr.take(Locator.all(root, of), 1));
