import * as Native from "@effect/ui-native/Native";
import { describe, expect, it } from "@effect/vitest";
import type * as SentryWrapper from "@sentry/react-native/dist/js/wrapper";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Exit from "effect/Exit";
import { constVoid, flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import { Play, TestHost } from "effect/ui/testing";
import * as UiSchema from "effect/ui/UiSchema";
import { afterEach, beforeEach } from "vitest";

import { reported } from "../../src/crash/CrashReports.ts";
import { callsOf, device, phone, vendor } from "../native/vendor.ts";

type Handler = (error: unknown, isFatal: boolean) => void;

/** What React Native and Hermes give the app, and what became of it. */
const runtime = {
  ended: [] as unknown[],
  handler: ((error) => {
    runtime.ended.push(error);
  }) as Handler,
  onUnhandled: constVoid as (id: number, reason: unknown) => void,
};
const reactNative = runtime.handler;

interface Sent {
  readonly event: {
    readonly level: string;
    readonly exception: {
      readonly values: readonly {
        readonly type: string;
        readonly mechanism: { readonly type: string };
      }[];
    };
    readonly debug_meta?: unknown;
    readonly dist?: string;
    readonly release: string;
  };
  readonly text: string;
  readonly hardCrashed: boolean;
}

const sent: Sent[] = [];

const parsed = flow(
  Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown)),
  Option.getOrThrow
);

const taken = (base64: string, options: { readonly hardCrashed: boolean }) => {
  const text = Result.getOrThrow(Base64.decodeString(base64));
  sent.push({
    event: parsed(Str.split(text, "\n")[2]) as Sent["event"],
    text,
    ...options,
  });

  return Promise.resolve(true);
};

const native = {
  "ExpoCrypto.randomUUID": () => "7b142aa6-973f-48e2-9ba1-ba9675867b6d",
  "RNSentry.captureEnvelope": taken,
  "RNSentry.fetchNativeRelease": () =>
    Promise.resolve({ build: "23", id: "app.gloups.health", version: "1.0.0" }),
};

beforeEach(() => {
  sent.length = 0;
  runtime.ended.length = 0;
  runtime.handler = reactNative;
  phone({ os: "ios", has: native });
  Object.assign(globalThis, {
    ErrorUtils: {
      getGlobalHandler: () => runtime.handler,
      setGlobalHandler: (handler: Handler) => {
        runtime.handler = handler;
      },
    },
    HermesInternal: {
      enablePromiseRejectionTracker: (options: {
        readonly onUnhandled: typeof runtime.onUnhandled;
      }) => {
        runtime.onUnhandled = options.onUnhandled;
      },
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "_sentryDebugIds");
});

const summaries = () =>
  Arr.map(sent, ({ event, hardCrashed }) => ({
    hardCrashed,
    level: event.level,
    of: Arr.map(
      event.exception.values,
      ({ mechanism, type }) => `${type} ${mechanism.type}`
    ),
  }));

/** Runs `use` in an app whose crashes are reported. */
const inApp = <A, E>(
  use: Effect.Effect<A, E>,
  app: Layer.Layer<never> = Layer.empty
) => use.pipe(Effect.provide(reported(app).pipe(Layer.provide(device))));

/** Lets the promises of native calls and the fibers they resume go on. */
const settled = Effect.callback<void>((resume) => {
  setImmediate(() => resume(Effect.void));
});

const quoting = () =>
  new TypeError("secret-email@example.test ate secret-meal");

describe("an error no one caught", () => {
  it.effect("is kept by native, then React Native ends the app", () =>
    inApp(
      Effect.gen(function* () {
        const error = quoting();
        runtime.handler(error, true);

        expect(runtime.ended).toStrictEqual([]);
        yield* settled;

        expect(summaries()).toStrictEqual([
          { hardCrashed: true, level: "fatal", of: ["TypeError onerror"] },
        ]);
        expect(sent[0]?.text).not.toContain("secret");
        expect(runtime.ended).toStrictEqual([error]);
      })
    )
  );

  it.effect("passes at once when React Native throws it again", () => {
    // What that handler throws, the runtime gives to ours.
    runtime.handler = (error, isFatal) => {
      runtime.ended.push(error);

      if (runtime.ended.length === 1) {
        runtime.handler(error, isFatal);
      }
    };

    return inApp(
      Effect.gen(function* () {
        const error = quoting();
        runtime.handler(error, true);
        yield* settled;

        expect(sent).toHaveLength(1);
        expect(runtime.ended).toStrictEqual([error, error]);
      })
    );
  });

  it.effect("ends the app within two seconds of a native that is stuck", () => {
    phone({
      os: "ios",
      has: {
        ...native,
        "RNSentry.captureEnvelope": () => Effect.runPromise(Effect.never),
      },
    });

    return inApp(
      Effect.gen(function* () {
        runtime.handler(quoting(), true);
        yield* settled;
        yield* TestClock.adjust("1900 millis");
        yield* settled;
        expect(runtime.ended).toHaveLength(0);

        yield* TestClock.adjust("100 millis");
        yield* settled;
        expect(runtime.ended).toHaveLength(1);
      })
    );
  });

  it.effect("ends the app at once when native has no Sentry", () => {
    phone({
      os: "ios",
      has: {
        ...native,
        "RNSentry.captureEnvelope": () => Promise.reject(new Error("no")),
      },
    });

    return inApp(
      Effect.gen(function* () {
        runtime.handler(quoting(), true);
        yield* settled;

        expect(runtime.ended).toHaveLength(1);
      })
    );
  });

  it.effect("is left to React Native once the app is closed", () =>
    Effect.gen(function* () {
      yield* inApp(Effect.void);

      expect(runtime.handler).toBe(reactNative);
    })
  );
});

it.effect(
  "a rejected promise no one caught is reported, and the app goes on",
  () =>
    inApp(
      Effect.gen(function* () {
        runtime.onUnhandled(
          1,
          Object.assign(new Error("secret"), { code: "ERR_UNAVAILABLE" })
        );
        yield* settled;

        expect(summaries()).toStrictEqual([
          {
            hardCrashed: false,
            level: "error",
            of: ["Error(ERR_UNAVAILABLE) onunhandledrejection"],
          },
        ]);
        expect(runtime.ended).toStrictEqual([]);
      })
    )
);

it.effect("an event tells the release, the build and the source map", () => {
  Object.assign(globalThis, {
    _sentryDebugIds: { "a stack": "7b142aa6-973f-48e2-9ba1-ba9675867b6d" },
  });

  return inApp(
    Effect.gen(function* () {
      const error = quoting();
      error.stack = "TypeError\n    at f (address at /app/main.jsbundle:1:2)";
      runtime.onUnhandled(1, error);
      yield* settled;

      expect(sent[0]?.event).toMatchObject({
        debug_meta: {
          images: [
            {
              code_file: "app:///main.jsbundle",
              debug_id: "7b142aa6-973f-48e2-9ba1-ba9675867b6d",
              type: "sourcemap",
            },
          ],
        },
        dist: "23",
        release: "gloups-mobile.1.0.0",
      });
    })
  );
});

describe("what Effect catches", () => {
  const Message = UiSchema.TaggedEnum({ Pressed: {} });

  const Broken = Native.component({
    name: "Broken",
    model: Schema.Boolean,
    message: Message,
  }).make({
    init: () => false,
    update: () => true,
    view: () => {
      throw quoting();
    },
  });

  const Page = Native.component({
    name: "Page",
    model: Schema.Boolean,
    message: Message,
  }).make({
    init: () => false,
    update: () => true,
    view: (h) =>
      h.view.children(Broken(h, { fallback: () => h.text.children("sorry") })),
  });

  it.effect("a component that fails is reported once", () =>
    inApp(
      Effect.gen(function* () {
        yield* settled;

        expect(summaries()).toStrictEqual([
          { hardCrashed: false, level: "error", of: ["TypeError effect"] },
        ]);
        expect(sent[0]?.text).not.toContain("secret");
      }),
      Play.make(Page, {}).pipe(
        Effect.orDie,
        Layer.effectDiscard,
        Layer.provide(TestHost.layer())
      )
    )
  );

  it.effect("a defect that is logged is, and an expected failure is not", () =>
    inApp(
      Effect.gen(function* () {
        yield* settled;

        expect(summaries()).toStrictEqual([
          { hardCrashed: false, level: "error", of: ["TypeError effect"] },
        ]);
      }),
      Layer.effectDiscard(
        Effect.gen(function* () {
          yield* Effect.logError("one", Cause.die(quoting()));
          yield* Effect.logError("two", Cause.fail(quoting()));
        })
      )
    )
  );

  it.effect("an app that dies as it starts is reported", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(
        inApp(Effect.void, Layer.effectDiscard(Effect.die(quoting())))
      );
      yield* settled;

      expect(Exit.isFailure(exit)).toBe(true);
      expect(summaries()).toStrictEqual([
        { hardCrashed: false, level: "error", of: ["TypeError effect"] },
      ]);
    })
  );
});

it.effect("native is asked for the same as by Sentry's own JavaScript", () =>
  Effect.gen(function* () {
    // What its files read as they load, on an app with TurboModules.
    const host = globalThis as unknown as {
      readonly vendorHosts: { readonly "react-native": object };
    };
    Object.assign(host.vendorHosts["react-native"], { AppRegistry: {} });
    Object.assign(host, { RN$Bridgeless: true, require: () => ({}) });
    const { NATIVE } = vendor<typeof SentryWrapper>(
      "@sentry/react-native/dist/js/wrapper.js"
    );
    NATIVE.enableNative = true;

    const ours = yield* Effect.andThen(
      Effect.sync(() => {
        runtime.handler(quoting(), true);
      }),
      settled
    ).pipe(inApp, callsOf);
    const [report] = sent;

    const theirs = yield* Effect.andThen(
      Effect.promise(() => Promise.resolve(NATIVE.fetchNativeRelease())),
      Effect.promise(() =>
        NATIVE.sendEnvelope([
          { event_id: "7b142aa6973f48e29ba1ba9675867b6d" },
          [[{ type: "event" }, report?.event]],
        ] as unknown as Parameters<typeof NATIVE.sendEnvelope>[0])
      )
    ).pipe(callsOf);

    expect(theirs).toHaveLength(2);
    expect(
      Arr.filter(ours, ([name]) => Str.startsWith(name, "RNSentry."))
    ).toStrictEqual(theirs);
  })
);
