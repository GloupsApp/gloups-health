import { expect, it } from "@effect/vitest";
import { turnOf } from "@gloups/domain/Coach/Turn.id";
import { TurnOpen } from "@gloups/domain/Coach/TurnOpen.rejection";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import { AskTurn, AskTurnLive } from "../../src/coach/AskTurn.ts";
import { sam } from "../sync/journal.ts";

const question = {
  language: "en",
  message: "And tomorrow?",
  turn: turnOf(sam, "two"),
} as const;

/** Asks a server where the answer before ends at the call `free`. */
const askWhen = Effect.fnUntraced(function* (free: number) {
  const calls: unknown[] = [];
  const client = {
    AskCoach: (input: unknown) =>
      Effect.suspend(() => {
        calls.push(input);

        return calls.length < free ? TurnOpen.make() : Effect.void;
      }),
  } as unknown as Layer.Success<typeof GloupsApi.layerClient>;
  const asking = yield* Effect.suspend(
    () => AskTurn.make(question).effect
  ).pipe(
    Effect.provide(
      AskTurnLive.pipe(
        Layer.provide(Layer.succeed(GloupsApi.Client, client as never))
      )
    ),
    Effect.exit,
    Effect.forkChild
  );
  yield* TestClock.adjust("5 seconds");

  return { calls, exit: yield* Fiber.join(asking) };
});

it.effect("waits for the turn before to be over, under one name", () =>
  Effect.gen(function* () {
    const { calls, exit } = yield* askWhen(3);
    expect(calls).toStrictEqual([question, question, question]);
    expect(exit).toMatchObject({ _tag: "Success" });
  })
);

it.effect("gives up on a turn that does not end", () =>
  Effect.gen(function* () {
    const { exit } = yield* askWhen(1000);
    expect(exit).toMatchObject({ _tag: "Failure" });
  })
);
