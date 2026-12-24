// Tells Sentry of what went wrong in JavaScript, through its native SDK: none
// of its JavaScript is in the app, as it would bring React. Native code starts
// that SDK, in a release that was given an address to send to (see
// plugins/with-crash-reporting.cjs), and ignores a report when it has not.
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as MutableHashSet from "effect/MutableHashSet";
import * as Record from "effect/Record";
import * as Str from "effect/String";

import app from "../../app.json" with { type: "json" };
import { turbo, uuid } from "../native/services/Module.ts";
import { type Caught, type CrashEvent, crashEvent, envelope } from "./event.ts";

export class CrashReports extends Context.Service<
  CrashReports,
  {
    /** Sends what was thrown, once a launch. Never fails: there is no one to tell. */
    readonly report: (
      thrown: unknown,
      how: { readonly caught: Caught; readonly fatal: boolean }
    ) => Effect.Effect<void>;
  }
>()("@gloups/mobile/crash/CrashReports") {}

interface RNSentry {
  readonly fetchNativeRelease: () => Promise<{ readonly build: string }>;
  readonly captureEnvelope: (
    base64: string,
    options: { readonly hardCrashed: boolean }
  ) => Promise<boolean>;
}

const sentry = turbo<RNSentry>("RNSentry");

interface ExceptionsManager {
  readonly reportException: (error: {
    readonly extraData: object;
    readonly id: number;
    readonly isFatal: boolean;
    readonly message: string;
    readonly stack: readonly [];
  }) => void;
}

/**
 * Ends the app, as React Native does. The error's own words stay out of it:
 * the phone keeps them with its crash, and the stores show them to us.
 */
const endApp = turbo<ExceptionsManager>("ExceptionsManager")(
  "reportException",
  (native) => {
    native.reportException({
      extraData: {},
      id: 0,
      isFatal: true,
      message: "A JavaScript error, reported apart",
      stack: [],
    });
  }
).pipe(Effect.ignore);

type Handler = (error: unknown, isFatal: boolean) => void;

/** What React Native, Hermes and the bundle put on `globalThis`. */
const globals = globalThis as unknown as {
  readonly ErrorUtils: {
    readonly getGlobalHandler: () => Handler;
    readonly setGlobalHandler: (handler: Handler) => void;
  };
  readonly HermesInternal: {
    readonly enablePromiseRejectionTracker: (options: {
      readonly allRejections: boolean;
      readonly onUnhandled: (id: number, reason: unknown) => void;
      readonly onHandled: (id: number) => void;
    }) => void;
  };
  /** The id of the bundle's source map, by a stack that names the bundle. */
  readonly _sentryDebugIds?: Readonly<Record<string, string>>;
};

export const layer: Layer.Layer<CrashReports> = Layer.effect(
  CrashReports,
  Effect.gen(function* () {
    const services = yield* Effect.context();
    /** What was sent since the app started: each failure's types and frames. */
    const seen = MutableHashSet.empty<unknown>();

    /**
     * Whether it is to be sent. One failure can go up through several hands,
     * and one that comes back each second would use up what Sentry takes in a
     * month. The end of the app is always told.
     */
    const isNews = ({ exception, level }: CrashEvent): boolean => {
      const failure = Arr.map(exception.values, ({ stacktrace, type }) => ({
        frames: stacktrace.frames,
        type,
      }));
      const isKnown = MutableHashSet.has(seen, failure);
      MutableHashSet.add(seen, failure);

      return level === "fatal" || !isKnown;
    };

    const send = Effect.fnUntraced(function* (
      thrown: unknown,
      how: { readonly caught: Caught; readonly fatal: boolean }
    ) {
      const id = yield* uuid;
      const { build } = yield* sentry("fetchNativeRelease", (native) =>
        native.fetchNativeRelease()
      ).pipe(Effect.orElseSucceed(() => ({ build: undefined })));

      const at = yield* Clock.currentTimeMillis;

      const event = crashEvent({
        ...how,
        thrown,
        id: Str.replaceAll(id, "-", ""),
        at,
        release: `gloups-mobile.${app.expo.version}`,
        build,
        debugId: Record.values(globals["_sentryDebugIds"] ?? {})[0],
      });

      if (!isNews(event)) {
        return;
      }

      const base64 = yield* envelope(event);

      yield* sentry("captureEnvelope", (native) =>
        native.captureEnvelope(base64, { hardCrashed: how.fatal })
      );
    });

    return {
      report: (thrown, how) =>
        send(thrown, how).pipe(
          Effect.ignoreCause,
          Effect.provideContext(services)
        ),
    };
  })
);

/** Reports what no one caught, then ends the app if it cannot go on. */
const uncaught = Layer.effectDiscard(
  Effect.gen(function* () {
    const { report } = yield* CrashReports;
    const services = yield* Effect.context();
    const run = Effect.runForkWith(services);

    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const { ErrorUtils } = globals;
        const before = ErrorUtils.getGlobalHandler();

        ErrorUtils.setGlobalHandler((error, isFatal) => {
          report(error, { caught: "onerror", fatal: isFatal }).pipe(
            Effect.timeoutOption("2 seconds"),
            Effect.andThen(isFatal ? endApp : Effect.void),
            run
          );
        });

        return before;
      }),
      (before) =>
        Effect.sync(() => {
          globals.ErrorUtils.setGlobalHandler(before);
        })
    );

    globals.HermesInternal.enablePromiseRejectionTracker({
      allRejections: true,
      onUnhandled: (_, reason) => {
        run(report(reason, { caught: "onunhandledrejection", fatal: false }));
      },
      onHandled: () => {},
    });
  })
);

const reportDefects = Effect.fnUntraced(function* (
  cause: Cause.Cause<unknown>
) {
  const { report } = yield* CrashReports;

  for (const reason of cause.reasons) {
    if (Cause.isDieReason(reason)) {
      yield* report(reason.defect, { caught: "effect", fatal: false });
    }
  }
});

/**
 * Effect UI logs a component, a Command or a query that dies, and Effect a
 * fiber no one watches: the cause of a log is where all of them pass.
 */
const logged = Logger.layer(
  [
    Effect.gen(function* () {
      const services = yield* Effect.context<CrashReports>();
      const run = Effect.runForkWith(services);

      return Logger.make(({ cause }) => {
        cause.pipe(reportDefects, run);
      });
    }),
  ],
  { mergeWithExisting: true }
);

/** `app`, with each of its crashes reported. Not in development. */
export const reported = <A, E, R>(
  mounted: Layer.Layer<A, E, R>
): Layer.Layer<A, E, R> =>
  __DEV__
    ? mounted
    : mounted.pipe(
        // One that dies as it starts would show nothing, and log it out of
        // reach of the logger above.
        Layer.tapCause(reportDefects),
        Layer.provide(Layer.merge(uncaught, logged)),
        Layer.provide(layer)
      );
