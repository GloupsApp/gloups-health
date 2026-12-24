import * as Keyboard from "@effect/ui-native/kit/Keyboard";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { noop } from "effect/ui/Component";
import { Story } from "effect/ui/testing";

import {
  ForgetSmall,
  PhotoConfirmation,
  PhotoConfirmationEvents,
  ShrinkShot,
} from "../../src/meals/components/PhotoConfirmation.ts";

/** A story also fails when it ends with an event nobody expected. */
const shown = {
  failed: false,
  remaining: 3,
  sending: false,
  shot: { depth: null, uri: "file:///cache/shot.jpg" },
};
const confirming = Story.make(PhotoConfirmation, shown);
const pressed = { _tag: "PressedAnalyse" } as const;
const small = "file:///cache/small.jpg";

it.effect("sends once, however often it is asked before it is small", () =>
  Effect.gen(function* () {
    const story = yield* confirming;
    story
      .keepPending(ShrinkShot)
      .send({ _tag: "Typed", note: "  no sauce " })
      .send(pressed)
      .resolve(Keyboard.Dismiss, undefined)
      .send(pressed)
      .resolve(ShrinkShot, small)
      .emitted(
        PhotoConfirmationEvents.Confirmed({ note: "no sauce", uri: small })
      );
  })
);

it.effect("sends nothing by itself, even once it is small", () =>
  Effect.gen(function* () {
    const story = yield* confirming;
    story.resolve(ShrinkShot, small);
    expect(story.model).toMatchObject({ small, waiting: false });
  })
);

it.effect("sends nothing of a picture nobody can read, and says so", () =>
  Effect.gen(function* () {
    const story = yield* confirming;
    story
      .keepPending(ShrinkShot)
      .send(pressed)
      .resolve(Keyboard.Dismiss, undefined)
      .resolve(ShrinkShot, null);
    expect(story.model).toMatchObject({ failed: true, waiting: false });
  })
);

it.effect("forgets the small picture of a plate that is retaken or left", () =>
  Effect.gen(function* () {
    for (const [tag, told] of [
      ["PressedRetake", PhotoConfirmationEvents.Retaken()],
      ["PressedClose", PhotoConfirmationEvents.Closed()],
    ] as const) {
      const story = yield* confirming;
      story
        .resolve(ShrinkShot, small)
        .send({ _tag: tag })
        .expectExact(ForgetSmall.make({ small }))
        .emitted(told)
        .resolve(ForgetSmall, noop);
    }
  })
);

it.effect("leaves the picture to who sends it, even once the page closes", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(PhotoConfirmation, {
      ...shown,
      sending: true,
    });
    story
      .resolve(ShrinkShot, small)
      .send({ _tag: "PressedClose" })
      .expectExact(ForgetSmall.make({ small: null }))
      .emitted(PhotoConfirmationEvents.Closed())
      .resolve(ForgetSmall, noop);
  })
);
