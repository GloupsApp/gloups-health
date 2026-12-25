import * as Native from "@effect/ui-native/Native";
import { EdgeApi, MOBILE_SCREENS, type MobileEvent } from "@gloups/contracts";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as HttpApiClient from "effect/http-api/HttpApiClient";
import * as HttpClient from "effect/http/HttpClient";
import { isHttpClientError } from "effect/http/HttpClientError";
import * as Layer from "effect/Layer";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as Router from "effect/ui/Router";

import { inFront } from "#sync/moments";

const MAX_QUEUED = 100;
const BATCH_SIZE = 20;
const LONGEST_MS = Duration.toMillis("5 minutes");

/** What happened, in the contract's closed lists: there is no room for a word of anyone's. */
export type Report = Pick<MobileEvent, "name" | "operation" | "outcome">;

/** A route group or `unknown`: a whole path can hold an id. */
export const screenOf = (path: string): MobileEvent["operation"] => {
  const [group] = Str.split(Str.replace(path, /^\/|[?#].*$/gu, ""), "/");
  const name = Str.isEmpty(group) ? "home" : group;

  return Option.getOrElse(
    Arr.findFirst(MOBILE_SCREENS, (screen) => screen === name),
    () => "unknown" as const
  );
};

/** The class of a status, so the status itself never leaves the phone. */
export const httpOutcome = (status: number): MobileEvent["outcome"] => {
  if (status >= 500) {
    return "http_5xx";
  }

  if (status >= 400) {
    return "http_4xx";
  }

  return status >= 300 ? "http_3xx" : "http_2xx";
};

interface Tracking {
  /** Counts it. What does not fit the queue is dropped, and counted too. */
  readonly track: (report: Report, durationMs?: number) => Effect.Effect<void>;
  /** Sends a batch, if there is one. What did not arrive waits for the next. */
  readonly flush: Effect.Effect<void>;
}

/** Anonymous events. Nothing is counted where no Layer is given, as in development. */
export const Telemetry = Context.Reference<Tracking>(
  "@gloups/mobile/telemetry/Telemetry",
  { defaultValue: () => ({ track: () => Effect.void, flush: Effect.void }) }
);

interface Options {
  /** `https://api.gloups.app`, with no path. */
  readonly origin: string;
  /** The version of the app. */
  readonly release: string;
}

const make = Effect.fnUntraced(function* ({ origin, release }: Options) {
  const { os } = yield* Native.Device;
  const { events } = yield* HttpApiClient.make(EdgeApi, { baseUrl: origin });
  const said = {
    platform: os === "android" ? "android" : "ios",
    release: Str.slice(
      Str.replaceAll(release, /[^A-Za-z0-9._+-]/gu, "-"),
      0,
      64
    ),
  } as const;

  let queued: readonly MobileEvent[] = [];
  let dropped = 0;

  const add = (
    report: Report,
    measured: Pick<MobileEvent, "count" | "durationMs"> = {}
  ) =>
    Effect.map(DateTime.nowAsDate, (timestamp) => {
      queued = Arr.append(queued, {
        ...report,
        ...said,
        timestamp,
        ...measured,
      });
    });

  const track: Tracking["track"] = (report, durationMs) =>
    Effect.suspend(() => {
      if (queued.length >= MAX_QUEUED) {
        dropped += 1;

        return Effect.void;
      }

      return add(
        report,
        durationMs === undefined
          ? {}
          : {
              durationMs: Num.clamp(Math.round(durationMs), {
                minimum: 0,
                maximum: LONGEST_MS,
              }),
            }
      );
    });

  const turn = yield* Semaphore.make(1);
  const flush = Effect.gen(function* () {
    if (dropped > 0 && queued.length < MAX_QUEUED) {
      const count = Math.min(10_000, dropped);
      dropped = 0;
      yield* add(
        { name: "queue_dropped", operation: "queue", outcome: "dropped" },
        { count }
      );
    }

    const batch = Arr.take(queued, BATCH_SIZE);

    if (Arr.isReadonlyArrayEmpty(batch)) {
      return;
    }

    const isSettled = yield* events.record({ payload: { events: batch } }).pipe(
      // Anonymous: a trace would tie it to what the person was doing.
      Effect.provideService(HttpClient.TracerPropagationEnabled, false),
      Effect.timeout("30 seconds"),
      Effect.as(true),
      // One that is refused would be refused again, so it is let go.
      Effect.catchTag("TooManyRequests", () => Effect.succeed(true)),
      Effect.catch((error) =>
        Effect.succeed(
          isHttpClientError(error) && (error.response?.status ?? 500) < 500
        )
      )
    );

    if (isSettled) {
      queued = Arr.drop(queued, batch.length);
    }
  }).pipe((work) => turn.withPermit(work));

  return { track, flush };
});

/** React Native's own hook for an error nothing caught. */
interface ErrorUtils {
  readonly getGlobalHandler: () => Handler;
  readonly setGlobalHandler: (handler: Handler) => void;
}
type Handler = (error: unknown, isFatal?: boolean) => void;

/** Counts an uncaught error, saying nothing of it, and hands it to who had it. */
const countUncaught = ({ flush, track }: Tracking) =>
  Effect.gen(function* () {
    const { ErrorUtils: hook } = globalThis as {
      readonly ErrorUtils?: ErrorUtils;
    };

    if (hook === undefined) {
      return;
    }

    const context = yield* Effect.context<never>();
    const run = Effect.runForkWith(context);
    const report = Effect.andThen(
      track({
        name: "js_error",
        operation: "unhandled_js",
        outcome: "error",
      }),
      flush
    );
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const before = hook.getGlobalHandler();
        hook.setGlobalHandler((error, isFatal) => {
          run(report);
          before(error, isFatal);
        });

        return before;
      }),
      (before) => Effect.sync(() => hook.setGlobalHandler(before))
    );
  });

/**
 * Counts the start, each screen and each uncaught error, and sends what was
 * counted twice a minute and when the app leaves the front.
 */
export const layer = (options: Options) =>
  Layer.effect(
    Telemetry,
    Effect.gen(function* () {
      const tracking = yield* make(options);
      const router = yield* Router.Router;
      yield* countUncaught(tracking);

      yield* router.changes.pipe(
        Stream.map(({ url }) => screenOf(url)),
        Stream.changes,
        // The tabs share one route, and count themselves.
        Stream.filter((operation) => operation !== "home"),
        Stream.runForEach((operation) =>
          tracking.track({ name: "screen", operation, outcome: "success" })
        ),
        Effect.forkScoped
      );
      yield* inFront.pipe(
        Stream.runForEach((isInFront) =>
          isInFront ? Effect.void : tracking.flush
        ),
        Effect.forkScoped
      );
      yield* tracking.flush.pipe(
        Effect.delay("30 seconds"),
        Effect.forever,
        Effect.forkScoped
      );

      return tracking;
    })
  );

/** Tells how long the app took to be drawn. Provide the mounted app to it. */
export const started = (at: number) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const { track } = yield* Telemetry;
      const now = yield* Clock.currentTimeMillis;

      yield* track(
        { name: "startup", operation: "app_start", outcome: "success" },
        now - at
      );
    })
  );

/** Counts each answer of the API over the client it is given, by its class only. */
export const countedHttp = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const { track } = yield* Telemetry;
    const client = yield* HttpClient.HttpClient;

    return HttpClient.transform(client, (send) =>
      Effect.gen(function* () {
        const from = yield* Clock.currentTimeMillis;
        const count = (outcome: MobileEvent["outcome"]) =>
          Effect.flatMap(Clock.currentTimeMillis, (now) =>
            track({ name: "http", operation: "api", outcome }, now - from)
          );

        return yield* send.pipe(
          Effect.tap(({ status }) => count(httpOutcome(status))),
          Effect.tapError(({ response }) =>
            count(
              response === undefined
                ? "network_error"
                : httpOutcome(response.status)
            )
          )
        );
      })
    );
  })
);
