import { describe, expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Exit from "effect/Exit";
import { flow } from "effect/Function";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Crash, crashEvent, envelope } from "../../src/crash/event.ts";

const ID = "7b142aa6973f48e29ba1ba9675867b6d";
const DEBUG_ID = "7b142aa6-973f-48e2-9ba1-ba9675867b6d";

const crash: Omit<Crash, "thrown"> = {
  at: 1_798_000_000_500,
  build: "23",
  caught: "onerror",
  debugId: DEBUG_ID,
  fatal: true,
  id: ID,
  release: "gloups-mobile.1.0.0",
};

/** An error as Hermes makes it: its stack starts with its message. */
const thrownAt = (
  error: Error,
  frames: readonly string[] = [
    "performAuthAction (address at /var/secret-home/Gloups.app/main.jsbundle:1:12344)",
  ]
) => {
  error.stack = `${error.name}: ${error.message}\n${Arr.join(
    Arr.map(frames, (frame) => `    at ${frame}`),
    "\n"
  )}`;

  return error;
};

const typesOf = (thrown: unknown) =>
  Arr.map(
    crashEvent({ ...crash, thrown }).exception.values,
    ({ type }) => type
  );

const framesOf = (thrown: unknown) =>
  Arr.flatMap(
    crashEvent({ ...crash, thrown }).exception.values,
    ({ stacktrace }) => stacktrace.frames
  );

describe("a crash event", () => {
  it("keeps what a source map needs, and nothing of what the app held", () => {
    const thrown = Object.assign(
      new TypeError("secret-email@example.test ate secret-meal"),
      {
        account: { accessToken: "secret-access-token" },
        body: { food: "secret-health-payload" },
        breadcrumbs: ["secret-screen-text"],
        input: "secret-password",
        request: { headers: { cookie: "secret-cookie" } },
        user: { email: "synthetic@example.test", id: "secret-user" },
      }
    );

    expect(crashEvent({ ...crash, thrown: thrownAt(thrown) })).toStrictEqual({
      debug_meta: {
        images: [
          {
            code_file: "app:///main.jsbundle",
            debug_id: DEBUG_ID,
            type: "sourcemap",
          },
        ],
      },
      dist: "23",
      environment: "production",
      event_id: ID,
      exception: {
        values: [
          {
            mechanism: { handled: false, type: "onerror" },
            stacktrace: {
              frames: [
                {
                  // Hermes counts a bytecode offset from 0, Sentry from 1.
                  colno: 12_345,
                  filename: "app:///main.jsbundle",
                  function: "performAuthAction",
                  lineno: 1,
                },
              ],
            },
            type: "TypeError",
          },
        ],
      },
      level: "fatal",
      platform: "javascript",
      release: "gloups-mobile.1.0.0",
      timestamp: 1_798_000_000.5,
    });
  });

  it("never takes a file name from an address, which can hold a token", () => {
    const token = "e2f729bf-2045-4b32-84d3-d154e565ab93";

    expect(
      framesOf(
        thrownAt(new Error("no"), [
          `reset (https://api.example.test/api/auth/reset-password/${token}:1:2)`,
          `reset (HTTP://api.example.test/${token}:1:2)`,
        ])
      )
    ).toStrictEqual([]);
  });

  it("keeps a file's name without its folders, query or spaces", () => {
    expect(
      Arr.map(
        framesOf(
          thrownAt(new Error("no"), [
            "a (address at /secret/index.android.bundle?token=secret:1:2)",
            "b (C:\\secret\\main.jsbundle#secret:3:4)",
            "c (/secret/secret meal.js:5:6)",
            "d (native)",
            "e (address at InternalBytecode.js:1:7)",
          ])
        ),
        ({ filename, lineno, colno }) => [filename, lineno, colno]
      )
    ).toStrictEqual([
      ["app:///main.jsbundle", 3, 4],
      ["app:///index.android.bundle", 1, 3],
    ]);
  });

  it("leaves out a function's name that is not one", () => {
    expect(
      framesOf(thrownAt(new Error("no"), ["secret meal (main.jsbundle:1:2)"]))
    ).toStrictEqual([
      { colno: 2, filename: "app:///main.jsbundle", lineno: 1 },
    ]);
  });

  it("reads no frame from a message that imitates one", () => {
    const error = new Error(
      "secret\n    at secretMeal (secretPlate:1:2)\n    at secretWeight (secret72kg:3:4)"
    );

    expect(
      Arr.map(framesOf(thrownAt(error)), (frame) => frame.function)
    ).toStrictEqual(["performAuthAction"]);
  });

  it("keeps the nearest hundred frames, the deepest last", () => {
    const frames = framesOf(
      thrownAt(
        new Error("no"),
        Arr.makeBy(150, (index) => `f${index} (main.jsbundle:1:${index + 1})`)
      )
    );

    expect(frames).toHaveLength(100);
    expect([frames[0]?.function, frames[99]?.function]).toStrictEqual([
      "f99",
      "f0",
    ]);
  });

  it("carries a refusal's code in its type, after the causes", () => {
    const cause = thrownAt(new RangeError("secret-cause"));
    const thrown = Object.assign(
      new Error("secret-health-message", { cause }),
      { code: "ERR_UNAVAILABLE", name: "CodedError" }
    );

    expect(typesOf(thrown)).toStrictEqual([
      "RangeError",
      "CodedError(ERR_UNAVAILABLE)",
    ]);
  });

  it("follows five causes at most, even in a circle", () => {
    const thrown = new Error("no");
    thrown.cause = thrown;

    expect(typesOf(thrown)).toHaveLength(5);
  });

  it("takes neither a code nor a name that could be a sentence", () => {
    const named = Object.assign(new Error("no"), { name: "secret meal" });

    expect(
      Arr.map(
        [
          { code: "synthetic@example.test" },
          { code: "has spaces in it" },
          { code: { nested: "secret" } },
          "secret string rejection",
          undefined,
          named,
        ],
        typesOf
      )
    ).toStrictEqual([
      ["Error"],
      ["Error"],
      ["Error"],
      ["Error"],
      ["Error"],
      ["Error"],
    ]);
    expect(typesOf({ code: -1009 })).toStrictEqual(["Error(-1009)"]);
  });

  it("names no build and no source map that is not known", () => {
    const event = crashEvent({
      ...crash,
      build: undefined,
      debugId: undefined,
      thrown: new Error("no"),
    });

    expect(event).not.toHaveProperty("dist");
    expect(event).not.toHaveProperty("debug_meta");
  });
});

const linesOf = (base64: string) =>
  Base64.decodeString(base64).pipe(Result.getOrThrow, Str.split("\n"));

const parsed = flow(
  Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown)),
  Option.getOrThrow
);

describe("an envelope", () => {
  it.effect("holds the event alone, with its length", () =>
    Effect.gen(function* () {
      const event = crashEvent({
        ...crash,
        thrown: thrownAt(new Error("secret")),
      });
      const base64 = yield* envelope(event);
      const [header, item, payload, end] = linesOf(base64);

      expect(parsed(header)).toStrictEqual({ event_id: ID });
      expect(parsed(item)).toStrictEqual({
        content_type: "application/json",
        length: payload?.length,
        type: "event",
      });
      expect(parsed(payload)).toStrictEqual(event);
      expect(end).toBe("");
    })
  );

  it.effect("refuses a field of another shape, and drops an unknown one", () =>
    Effect.gen(function* () {
      const event = crashEvent({ ...crash, thrown: new Error("no") });
      const refused = yield* Effect.exit(
        envelope({ ...event, release: "secret meal" })
      );
      const added = yield* envelope(
        Object.assign({}, event, { user: "secret-user" })
      );

      expect(Exit.isFailure(refused)).toBe(true);
      expect(Arr.join(linesOf(added), "\n")).not.toContain("secret");
    })
  );
});
