import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import { Account } from "@gloups/domain/Account/Account.aggregate";
import { QuestionReserved } from "@gloups/domain/Account/QuestionReserved.event";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import { MealLogged } from "@gloups/domain/Day/LogMeal.command";
import { newMeal } from "@gloups/domain/Day/Meal";
import { quotaWeek } from "@gloups/domain/rules/quota";
import { settled } from "@gloups/domain/testing/turns";
import * as Arr from "effect/Array";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as TestClock from "effect/testing/TestClock";
import { Locator, TestHost } from "effect/ui/testing";
import { beforeEach } from "vitest";

import { AppRoute } from "../../src/routes.ts";
import { labelled, withProp } from "../kit/bench.ts";
import {
  answers,
  date,
  eventually,
  monday,
  now,
  profiled,
  rice,
  sam,
} from "../sync/journal.ts";
import {
  answered,
  Coach,
  elevenOClock,
  open,
  sees,
  visited,
  world,
  wrote,
} from "./journal.ts";

const coach = new Coach();

beforeEach(() => {
  coach.reset();
  visited.length = 0;
});

const empty = Locator.text("Ask me a question, or tell me what you ate.");
const thinking = labelled("Looking at your day and your weeks...");

const announced = Effect.map(TestDevice.TestDevice, (device) =>
  Arr.flatMap(device.log(), (entry) =>
    Predicate.isTagged(entry, "Announce") ? [entry.announcement] : []
  )
);

const presses = (button: string) =>
  Effect.gen(function* () {
    const device = yield* TestDevice.TestDevice;
    device.answerAlert(button);
    yield* TestHost.settle;
  });

const alerts = Effect.map(TestDevice.TestDevice, (device) =>
  Arr.flatMap(device.log(), (entry) =>
    Predicate.isTagged(entry, "Alert") ? [entry.title] : []
  )
);

/** Starts over, as the person does from the menu. */
const startsOver = <E, R>(
  press: (label: string) => Effect.Effect<void, E, R>
) =>
  press("More options").pipe(
    Effect.andThen(presses("New conversation")),
    Effect.andThen(presses("Erase"))
  );

const thread = withProp("keyboardDismissMode")("on-drag");

/** Where the conversation was told to go: to a place, or to its end, animated or not. */
const movesOf = Effect.map(
  TestDevice.TestDevice,
  (device) =>
    (name = "scrollToEnd") =>
      Arr.flatMap(device.log(), (entry) =>
        Predicate.isTagged(entry, "Command") && entry.name === name
          ? [name === "scrollToEnd" ? entry.args[0] : entry.args]
          : []
      )
);

/** Where a scroll of 400 points is, over 1000. */
const at = (y: number) => ({
  contentHeight: 1000,
  contentWidth: 390,
  height: 400,
  width: 390,
  x: 0,
  y,
});

const plate = {
  items: [
    { name: "Sweet potato", quantity: "250 g" },
    { name: "Salmon", quantity: "120 g" },
  ],
  proteinG: 40,
  title: "Your dinner",
  totalKcal: 520,
};

layer(world(coach), { buildPerTest: true })("the coach", (it) => {
  it.effect("leaves the conversation its height in large text", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const device = yield* TestDevice.TestDevice;
        const page = yield* open();
        const sources = Locator.text("Calculations and sources");
        yield* page.shows(empty);
        yield* page.play.expect(Locator.inside(thread, sources)).toBeAbsent();

        device.setFontScale(3);
        yield* TestHost.settle;

        // Only the field stays out of what scrolls.
        yield* page.play.expect(sources).toHaveCount(1);
        yield* page.play.expect(Locator.inside(thread, sources)).toHaveCount(1);
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("shows the words as they are written, then the answer", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.shows(empty);

        yield* page.ask("  What is left today? ");
        yield* page.play.expect(labelled("You: What is left today?")).toExist();
        yield* page.shows(thinking);
        expect(page.field()).toBe("");

        yield* coach.plays(wrote("You have"));
        yield* page.shows(Locator.text("You have"));
        yield* coach.plays(wrote(" 950 left."));
        yield* page.shows(Locator.text("You have 950 left."));
        yield* coach.plays(answered({ text: "You have 950 left." }));
        yield* page.shows(labelled("Your coach: You have 950 left."));

        yield* page.play.expect(thinking).toBeAbsent();
        yield* page.play
          .expect(labelled("You: What is left today?"))
          .toHaveCount(1);
        yield* announced.pipe(
          answers([
            "Looking at your day and your weeks...",
            "You have 950 left.",
          ])
        );
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("says what it is at, and drops the words said on the way", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.ask("How much should I eat tonight?");
        yield* coach.plays(wrote("Let me see."));
        yield* page.shows(Locator.text("Let me see."));
        yield* coach.plays(
          { _tag: "Restarted" },
          { _tag: "Working", tool: "show_plate" }
        );
        yield* page.shows(labelled("Putting your plate together..."));
        yield* page.play.expect(labelled("Plate being prepared")).toExist();
        yield* page.play.expect(Locator.text("Let me see.")).toBeAbsent();
        yield* coach.plays(answered({ text: "Here it is." }));
        yield* page.shows(labelled("Your coach: Here it is."));
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect(
    "goes on while the app is closed, and is whole on the way back",
    () =>
      Effect.gen(function* () {
        const phone = yield* elevenOClock;
        yield* Effect.gen(function* () {
          const page = yield* open();
          yield* page.ask("How were my last weeks?");
          yield* coach.plays(wrote("Steady,"));
          yield* page.shows(Locator.text("Steady,"));
        }).pipe(Effect.provide(phone.app()), Effect.scoped);

        yield* coach.plays(wrote(" and"));
        // Another launch, while it is still being written.
        yield* Effect.gen(function* () {
          const page = yield* open();
          yield* page.shows(Locator.text("Steady, and"));
        }).pipe(Effect.provide(phone.app()), Effect.scoped);

        yield* coach.plays(answered({ text: "Steady, and down." }));
        yield* Effect.gen(function* () {
          const page = yield* open();
          yield* page.shows(labelled("Your coach: Steady, and down."));
          expect(coach.asked.length).toBe(1);
        }).pipe(Effect.provide(phone.app()), Effect.scoped);
      })
  );

  it.effect("a question sent as the sheet closes is asked all the same", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      const gate = yield* Deferred.make<void>();
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.shows(empty);
        coach.slowDown(Deferred.await(gate));
        yield* page.ask("Am I on track?");
        // The network answers a moment after the sheet has gone.
        yield* Effect.forkChild(
          settled.pipe(Effect.andThen(Deferred.succeed(gate, undefined)))
        );
      }).pipe(Effect.scoped, Effect.provide(phone.app()));
      yield* eventually(
        Effect.map(TestHost.settle, () => coach.asked.length),
        1
      );
    })
  );

  it.effect("starting over empties the page at once and stops the answer", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.ask("What is left today?");
        yield* coach.plays(wrote("You have"));
        yield* page.shows(Locator.text("You have"));

        yield* startsOver(page.press);
        yield* page.play.expect(empty).toExist();
        yield* page.play.expect(Locator.text("You have")).toBeAbsent();
        yield* eventually(
          TestClock.adjust("1 second").pipe(
            Effect.andThen(Effect.sync(() => coach.cut))
          ),
          1
        );

        yield* page.ask("And tomorrow?");
        yield* coach.plays(answered({ text: "Just as much." }));
        yield* page.shows(labelled("Your coach: Just as much."));
        yield* page.play.expect(labelled("You: And tomorrow?")).toHaveCount(1);
        yield* page.play
          .expect(labelled("You: What is left today?"))
          .toBeAbsent();
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("starting over takes along a question still on its way", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      const gate = yield* Deferred.make<void>();
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.shows(empty);
        coach.slowDown(Deferred.await(gate));
        yield* page.ask("What is left today?");
        yield* startsOver(page.press);
        yield* page.play.expect(empty).toExist();

        yield* Deferred.succeed(gate, undefined);
        yield* eventually(
          TestClock.adjust("1 second").pipe(
            Effect.andThen(Effect.sync(() => coach.asked.length - coach.cut))
          ),
          0
        );
        yield* page.play.expect(empty).toExist();
      }).pipe(Effect.provide(phone.app()));

      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.shows(empty);
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("keeps the conversation when the person thinks again", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.ask("Am I on track?");
        yield* coach.plays(answered({ text: "You are." }));
        yield* page.shows(labelled("Your coach: You are."));
        yield* page.press("More options");
        yield* presses("New conversation");
        yield* presses("Cancel");
        yield* page.play.expect(labelled("Your coach: You are.")).toExist();
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("brings the conversation back when it could not be cleared", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.ask("Am I on track?");
        yield* coach.plays(answered({ text: "You are." }));
        yield* page.shows(labelled("Your coach: You are."));
        phone.network.up = false;
        yield* startsOver(page.press);
        yield* page.shows(labelled("Your coach: You are."));
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("shows a meal put right twice in one answer", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      const days = yield* Day;
      yield* days.import(
        monday,
        [
          MealLogged.make({
            meal: newMeal({
              eatenAt: now,
              foods: [rice],
              id: "m-1",
              mealType: "lunch",
              model: null,
              photos: [],
              scale: null,
              source: "manual",
              spread: 0,
              title: "Rice",
            }),
          }),
        ],
        { commandId: "held" }
      );
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.ask("My lunch was a coffee, no, two");
        yield* coach.plays(
          {
            does: (actions) =>
              Effect.andThen(
                actions.fixMeal({ correction: "a coffee" }, "call-1"),
                actions.fixMeal({ correction: "two coffees" }, "call-2")
              ),
          },
          answered({ text: "Fixed." })
        );
        yield* page.shows(labelled("Your coach: Fixed."));
        yield* page.play
          .expect(Locator.text("Milky coffee fixed"))
          .toHaveCount(2);
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("gives back a question that got no answer", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.ask("What is left today?");
        yield* coach.plays(wrote("You"), { fails: "ai_failed" });
        yield* page.shows(Locator.text("Your question didn't go through"));
        yield* page.play
          .expect(labelled("You: What is left today?"))
          .toBeAbsent();
        expect(page.field()).toBe("What is left today?");

        // Sent again, it is a new question.
        yield* page.press("Send");
        yield* page.play
          .expect(Locator.text("Your question didn't go through"))
          .toBeAbsent();
        yield* coach.plays(answered({ text: "950." }));
        yield* page.shows(labelled("Your coach: 950."));
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect(
    "says it when the free AI is used up, and gives the words back",
    () =>
      Effect.gen(function* () {
        const phone = yield* elevenOClock;
        yield* Effect.gen(function* () {
          const page = yield* open();
          yield* page.ask("What is left today?");
          yield* coach.plays({ fails: "ai_used_up" });
          yield* page.shows(Locator.text("The free AI is used up for today"));
          expect(page.field()).toBe("What is left today?");
        }).pipe(Effect.provide(phone.app()));
      })
  );

  it.effect("tells of it to whoever is soon back, and not for ever", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const lost = Locator.text("Your question didn't go through");
        yield* Effect.scoped(
          Effect.gen(function* () {
            const page = yield* open();
            yield* page.ask("What is left today?");
            yield* coach.plays(wrote("You"), { fails: "ai_failed" });
            yield* page.shows(lost);
          })
        );
        yield* Effect.scoped(
          Effect.gen(function* () {
            const page = yield* open();
            yield* page.shows(lost);
            expect(page.field()).toBe("What is left today?");
          })
        );

        yield* TestClock.adjust("11 minutes");
        const page = yield* open();
        yield* page.shows(empty);
        yield* page.play.expect(lost).toBeAbsent();
        expect(page.field()).toBe("");
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("sends to the subscription once the week is used up", () =>
    Effect.gen(function* () {
      const accounts = yield* Account;
      yield* accounts.import(
        sam,
        Arr.makeBy(10, (n) =>
          QuestionReserved.make({ runId: `sam.${n}`, week: quotaWeek(now) })
        ),
        { commandId: "used" }
      );
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.shows(Locator.text("0 requests left this week"));
        yield* page.ask("What is left today?");
        yield* page.shows(
          Locator.text("Your requests for the week are used up")
        );
        expect(page.field()).toBe("What is left today?");
        yield* page.press("Discover Gloups unlimited");
        expect(visited).toStrictEqual([
          AppRoute.Paywall({ search: { reason: "coach" } }),
        ]);
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("says that the network is gone, and comes back by itself", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        phone.network.up = false;
        const page = yield* open();
        yield* page.shows(Locator.text("No network"));
        yield* page.play.expect(empty).toBeAbsent();

        phone.network.up = true;
        yield* TestClock.adjust("5 seconds");
        yield* page.shows(empty);
        yield* page.play.expect(Locator.text("No network")).toBeAbsent();
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("keeps a question the network lost in the field", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.shows(empty);
        phone.network.up = false;
        yield* page.ask("What is left today?");
        yield* page.shows(Locator.text("Your question didn't go through"));
        expect(page.field()).toBe("What is left today?");

        phone.network.up = true;
        yield* page.press("Send");
        yield* coach.plays(answered({ text: "950." }));
        yield* page.shows(labelled("Your coach: 950."));
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("does not wait for ever for a network that says nothing", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.shows(empty);
        coach.slowDown(Effect.never);
        yield* page.ask("What is left today?");
        yield* page.play.expect(thinking).toExist();
        yield* TestClock.adjust("30 seconds");
        yield* page.shows(Locator.text("Your question didn't go through"));
        expect(page.field()).toBe("What is left today?");
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("does not call lost a question that has its answer", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.shows(empty);
        phone.network.slow.set("AskCoach", Effect.never);
        yield* page.ask("What is left today?");
        yield* coach.plays(answered({ text: "950." }));
        yield* page.shows(labelled("Your coach: 950."));
        yield* TestClock.adjust("30 seconds");
        yield* TestHost.settle;
        yield* page.play
          .expect(Locator.text("Your question didn't go through"))
          .toBeAbsent();
        expect(page.field()).toBe("");
        // The page listens again.
        yield* page.ask("And tonight?");
        yield* coach.plays(answered({ text: "Soup." }));
        yield* page.shows(labelled("Your coach: Soup."));
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("shows a meal it logged, opens it, and takes it back", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      const days = yield* Day;
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.ask("I had a milky coffee");
        yield* coach.plays(
          {
            does: (actions) =>
              actions.logMeal({ description: "a milky coffee" }, "call-1"),
          },
          answered({ text: "Noted." })
        );
        yield* page.shows(Locator.text("Milky coffee added"));
        yield* page.play.expect(Locator.text("90\u00A0cal")).toExist();
        const [meal] = (yield* days.get(monday)).meals;

        yield* page.press("View Milky coffee");
        yield* sees(
          Effect.sync(() => {
            expect(visited).toStrictEqual([
              AppRoute.Meal({
                params: { id: meal?.id ?? "" },
                search: { date },
              }),
            ]);
          })
        );

        yield* page.press("Remove Milky coffee from your journal");
        yield* page.shows(Locator.text("Milky coffee removed"));
        yield* eventually(
          Effect.map(days.get(monday), ({ meals }) => meals.length),
          0
        );
        yield* page.play
          .expect(labelled("Remove Milky coffee from your journal"))
          .toBeAbsent();
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("notes a plate once, and offers it again once taken back", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      const days = yield* Day;
      yield* Effect.gen(function* () {
        const page = yield* open();
        const note = labelled("Add to your journal");
        yield* page.ask("What should I eat tonight?");
        yield* coach.plays(answered({ plate, text: "This." }));
        yield* page.shows(
          labelled("Your dinner, 520 calories, 40 grams of protein")
        );
        yield* page.play.expect(labelled("Salmon, 120 g")).toExist();

        // An impatient second press comes before the button is drawn as busy.
        const button = page.play.root.get(note);
        button.fire("press", { x: 0, y: 0 });
        button.fire("press", { x: 0, y: 0 });
        yield* page.shows(Locator.text("Milky coffee added"));
        yield* page.hides(note);
        yield* Effect.map(days.get(monday), ({ meals }) => meals.length).pipe(
          answers(1)
        );

        yield* page.press("Remove Milky coffee from your journal");
        yield* page.shows(note);
        yield* alerts.pipe(answers([]));
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("says when a plate cannot be noted", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.ask("What should I eat tonight?");
        yield* coach.plays(answered({ plate, text: "This." }));
        yield* page.shows(labelled("Add to your journal"));
        phone.network.up = false;
        yield* page.press("Add to your journal");
        yield* eventually(alerts, ["The plate wasn't logged"]);
        expect(
          page.props(labelled("Add to your journal"))["accessibilityState"]
        ).toMatchObject({ busy: false });
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("takes no question of the card while it answers another", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* profiled();
      yield* Effect.gen(function* () {
        const page = yield* open();
        const card = "Weekly challenge: No challenge this week yet";
        yield* page.shows(labelled(card));
        yield* page.ask("What is left today?");
        yield* coach.plays(wrote("You have"));
        yield* page.shows(Locator.text("You have"));

        yield* page.press(card);
        const question = labelled("Am I on track?");
        yield* page.play.expect(question).toExist();
        expect(page.props(question)).toMatchObject({
          accessibilityState: { disabled: true },
        });
        yield* coach.plays(answered({ text: "You have plenty." }));
        yield* page.shows(labelled("Your coach: You have plenty."));
        yield* page.press("Am I on track?");
        yield* page.shows(labelled("You: Am I on track for my goal?"));
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("pins the challenge of the week, and asks about it", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* profiled();
      const days = yield* Day;
      yield* days.import(monday, [], { commandId: "none" }).pipe(Effect.ignore);
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.shows(
          labelled("Weekly challenge: No challenge this week yet")
        );
        yield* page.ask("Give me a challenge");
        yield* coach.plays(
          {
            does: (actions) =>
              actions.setLever(
                { kind: "logged", target: 0, title: "Log every meal" },
                "call-1"
              ),
          },
          answered({ text: "Done." })
        );
        const card = "Weekly challenge: Log every meal, kept 0 days out of 7";
        yield* page.shows(labelled(card));
        // The card is there before the coach is done with the question.
        yield* page.shows(labelled("Your coach: Done."));
        yield* page.press(card);
        yield* page.play.expect(labelled("Monday, to come, today")).toExist();
        yield* page.press("Check in on my challenge");
        yield* page.play.expect(Locator.tag("modal")).toBeAbsent();
        yield* page.shows(
          labelled(
            "You: How am I doing on my weekly challenge? Should we adjust?"
          )
        );
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("offers questions, and starts a sentence to finish", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open();
        yield* page.shows(labelled("Log..."));
        yield* page.press("Log...");
        expect(page.field()).toBe("Log ");
        const device = yield* TestDevice.TestDevice;
        expect(device.log()).toContainEqual(
          expect.objectContaining({ _tag: "Command", name: "focus" })
        );

        yield* page.press("Am I on track for my goal?");
        yield* page.shows(labelled("You: Am I on track for my goal?"));
        // What was being written stays.
        expect(page.field()).toBe("Log ");
        yield* page.play.expect(labelled("Log...")).toBeAbsent();
        yield* coach.plays(answered({ text: "You are." }));
        yield* page.shows(labelled("Your coach: You are."));
        yield* page.shows(labelled("What could I change to make progress?"));
        yield* page.play
          .expect(labelled("Am I on track for my goal?"))
          .toBeAbsent();
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("writes a question handed over from another screen, unsent", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open({ ask: "Why so little protein?" });
        yield* page.shows(empty);
        expect(page.field()).toBe("Why so little protein?");
        expect(coach.asked.length).toBe(0);
        yield* page.press("Close the coach");
        expect(visited).toStrictEqual(["back"]);
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("keeps the field over the keyboard, and the end in view", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const page = yield* open();
        const device = yield* TestDevice.TestDevice;
        yield* page.ask("Am I on track?");
        yield* coach.plays(answered({ text: "You are." }));
        yield* page.shows(labelled("Your coach: You are."));

        const moves = yield* movesOf;
        const says = (event: string, payload: object) =>
          page.play.fire(thread, event, payload);
        const before = moves().length;
        yield* says("contentSizeChange", { height: 1000, width: 390 });
        yield* says("contentSizeChange", { height: 1020, width: 390 });
        yield* TestClock.adjust("250 millis");
        yield* TestHost.settle;
        expect(moves().slice(before)).toStrictEqual([true]);

        // Reading further up, the page stays where it is.
        yield* says("scrollBeginDrag", at(600));
        yield* says("scrollEndDrag", at(100));
        yield* says("contentSizeChange", { height: 1040, width: 390 });
        yield* TestClock.adjust("1 second");
        expect(moves().length).toBe(before + 1);

        yield* says("momentumScrollEnd", at(600));
        device.showKeyboard(300);
        yield* TestHost.settle;
        yield* says("layout", {
          layout: { height: 100, width: 390, x: 0, y: 0 },
        });
        // The height is on its way to 100, so native does not know the end yet.
        expect(moves("scrollTo")).toStrictEqual([[0, 940, true]]);
        yield* TestClock.adjust("300 millis");
        yield* TestHost.settle;
        expect(moves().slice(before)).toStrictEqual([true, true]);
      }).pipe(Effect.provide(phone.app()));
    })
  );

  it.effect("opens again at the end of a conversation still at hand", () =>
    Effect.gen(function* () {
      const phone = yield* elevenOClock;
      yield* Effect.gen(function* () {
        const moves = yield* movesOf;
        yield* Effect.gen(function* () {
          const page = yield* open();
          yield* page.ask("Am I on track?");
          yield* coach.plays(answered({ text: "You are." }));
          yield* page.shows(labelled("Your coach: You are."));
        }).pipe(Effect.scoped);

        for (const measuredFirst of [true, false]) {
          yield* Effect.gen(function* () {
            const page = yield* open();
            yield* page.play.expect(labelled("Your coach: You are.")).toExist();
            const before = moves().length;
            const laidOut = [
              ["contentSizeChange", { height: 1000, width: 390 }],
              ["layout", { layout: { height: 400, width: 390, x: 0, y: 0 } }],
            ] as const;
            const told = measuredFirst ? laidOut : Arr.reverse(laidOut);
            yield* Effect.forEach(
              told,
              ([event, payload]) => page.play.fire(thread, event, payload),
              { concurrency: 1 }
            );
            yield* TestHost.settle;
            // At once, and not from the top down.
            expect(moves().slice(before)).toStrictEqual([false]);
            yield* TestClock.adjust("1 second");
            expect(moves("scrollTo")).toStrictEqual([]);
          }).pipe(Effect.scoped);
        }
      }).pipe(Effect.provide(phone.app()));
    })
  );
});
