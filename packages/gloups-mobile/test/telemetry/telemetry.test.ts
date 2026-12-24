import * as NativeRouter from "@effect/ui-native/NativeRouter";
import { TestDevice } from "@effect/ui-native/testing";
import { describe, expect, layer, test } from "@effect/vitest";
import { type MobileEvent, mobileEventBatchSchema } from "@gloups/contracts";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientError from "effect/http/HttpClientError";
import type * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import * as Router from "effect/ui/Router";

import { AppRoute } from "../../src/routes.ts";
import * as Telemetry from "../../src/telemetry/Telemetry.ts";
import { aMoment, inFront } from "../sync/journal.ts";

const report = {
  name: "screen",
  operation: "meal",
  outcome: "success",
} as const;

/** A body of JSON, as it leaves. */
const textOf = ({ body }: HttpClientRequest.HttpClientRequest) =>
  new TextDecoder().decode(
    (body as { readonly body: Uint8Array<ArrayBuffer> }).body
  );

/** The API, which answers `status`, or nobody when it is null. */
const server = () => {
  const requests: HttpClientRequest.HttpClientRequest[] = [];
  const batches: (readonly MobileEvent[])[] = [];
  const answer: { status: number | null } = { status: 202 };
  const http = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make(
      Effect.fnUntraced(function* (request) {
        requests.push(request);

        if (request.method === "POST") {
          const { events } = yield* request.pipe(
            textOf,
            Schema.decodeEffect(Schema.fromJsonString(mobileEventBatchSchema)),
            Effect.orDie
          );
          batches.push(events);
        }

        if (answer.status === null) {
          return yield* new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({ request }),
          });
        }

        return HttpClientResponse.fromWeb(
          request,
          new Response(null, { status: answer.status })
        );
      })
    )
  );
  const launch = Telemetry.layer({
    origin: "https://api.example.test",
    release: "1.0.0 (beta)",
  }).pipe(Layer.provideMerge(http));
  const names = () =>
    Arr.map(
      Arr.flatten(batches),
      ({ name, operation, outcome }) => `${name} ${operation} ${outcome}`
    );

  return { answer, batches, http, launch, names, requests };
};

describe("what a path is counted as", () => {
  test.each([
    ["/", "home"],
    ["", "home"],
    ["/meal/6f1a4545-f057?date=2026-12-21", "meal"],
    ["/settings/agents", "settings"],
    ["/batch/session", "batch"],
    ["/log?q=an%20apple", "log"],
    ["/private-note", "unknown"],
  ])("%s is %s", (path, screen) => {
    expect(Telemetry.screenOf(path)).toBe(screen);
  });
});

test("sorts a status into its class", () => {
  expect(Arr.map([204, 301, 404, 503], Telemetry.httpOutcome)).toStrictEqual([
    "http_2xx",
    "http_3xx",
    "http_4xx",
    "http_5xx",
  ]);
});

layer(
  NativeRouter.layer({ prefixes: ["gloups://"], routes: AppRoute }).pipe(
    Layer.provideMerge(TestDevice.layer("ios"))
  ),
  { buildPerTest: true }
)("the events", (it) => {
  it.effect("carry what the contract accepts, and nothing of anyone", () => {
    const { batches, launch, requests } = server();

    return Effect.gen(function* () {
      yield* aMoment;
      const { flush, track } = yield* Telemetry.Telemetry;
      yield* track(report, 120.4);
      yield* track(report, 9_000_000);
      yield* flush;

      const events = Arr.flatten(batches);
      expect(events).toHaveLength(3);
      expect(events[1]).toStrictEqual({
        ...report,
        durationMs: 120,
        platform: "ios",
        release: "1.0.0--beta-",
        timestamp: DateTime.toDateUtc(DateTime.makeUnsafe(0)),
      });
      expect(events[2]?.durationMs).toBe(300_000);
      expect(requests[0]?.url).toBe(
        "https://api.example.test/api/telemetry/mobile"
      );
      expect(requests[0]?.headers).not.toHaveProperty("traceparent");
      expect(requests[0]?.headers).not.toHaveProperty("authorization");
    }).pipe(Effect.withSpan("a gesture"), Effect.provide(launch));
  });

  it.effect(
    "go by twenty, twice a minute and as the app leaves the front",
    () => {
      const { batches, launch } = server();

      return Effect.gen(function* () {
        yield* aMoment;
        const { track } = yield* Telemetry.Telemetry;
        yield* Effect.replicateEffect(track(report), 44, {
          concurrency: 1,
          discard: true,
        });
        // With the screen of the start: 45 in all.
        const sent = [];
        sent.push(batches.length);
        yield* TestClock.adjust("30 seconds");
        yield* aMoment;
        sent.push(batches.length);
        yield* inFront(false);
        yield* aMoment;
        sent.push(batches.length);

        expect(sent).toStrictEqual([0, 1, 2]);
        expect(Arr.map(batches, ({ length }) => length)).toStrictEqual([
          20, 20,
        ]);
      }).pipe(Effect.provide(launch));
    }
  );

  it.effect("wait while nobody answers, and are let go once refused", () => {
    const { answer, batches, launch } = server();

    return Effect.gen(function* () {
      yield* aMoment;
      const { flush, track } = yield* Telemetry.Telemetry;
      yield* flush;
      batches.length = 0;
      yield* track(report);

      for (const status of [null, 503, 400]) {
        answer.status = status;
        yield* flush;
      }
      yield* flush;
      expect(batches).toHaveLength(3);

      yield* track(report);
      answer.status = 429;
      yield* flush;
      yield* flush;
      expect(batches).toHaveLength(4);
    }).pipe(Effect.provide(launch));
  });

  it.effect("say how many were lost when nobody answers for long", () => {
    const { answer, batches, launch } = server();

    return Effect.gen(function* () {
      yield* aMoment;
      const { flush, track } = yield* Telemetry.Telemetry;
      yield* flush;
      batches.length = 0;
      yield* Effect.replicateEffect(track(report), 103, {
        concurrency: 1,
        discard: true,
      });
      answer.status = 202;
      yield* Effect.replicateEffect(flush, 7, {
        concurrency: 1,
        discard: true,
      });

      const events = Arr.flatten(batches);
      expect(events).toHaveLength(101);
      expect(
        Arr.filter(events, ({ name }) => name === "queue_dropped")
      ).toMatchObject([{ count: 3, operation: "queue", outcome: "dropped" }]);
    }).pipe(Effect.provide(launch));
  });

  it.effect("count each screen once, and the start", () => {
    const { launch, names } = server();

    return Effect.gen(function* () {
      const router = yield* Router.Router;
      yield* aMoment;
      yield* router.push(AppRoute.Meal({ params: { id: "m-1" }, search: {} }));
      yield* router.push(AppRoute.Meal({ params: { id: "m-2" }, search: {} }));
      yield* router.push(AppRoute.Agents());
      yield* aMoment;
      yield* Layer.build(Telemetry.started(0));
      const { flush } = yield* Telemetry.Telemetry;
      yield* flush;

      expect(names()).toStrictEqual([
        "screen home success",
        "screen meal success",
        "screen settings success",
        "startup app_start success",
      ]);
    }).pipe(Effect.provide(launch));
  });

  it.effect("count each answer of the API by its class only", () => {
    const events = server();
    const api = server();

    return Effect.gen(function* () {
      yield* aMoment;
      const client = yield* HttpClient.HttpClient;

      for (const status of [200, 404, 500, null]) {
        api.answer.status = status;
        yield* Effect.ignore(client.get("https://api.example.test/meal/m-1"));
      }
      const { flush } = yield* Telemetry.Telemetry;
      yield* flush;

      expect(Arr.drop(events.names(), 1)).toStrictEqual([
        "http api http_2xx",
        "http api http_4xx",
        "http api http_5xx",
        "http api network_error",
      ]);
    }).pipe(
      Effect.provide(
        Telemetry.countedHttp.pipe(
          Layer.provide(api.http),
          Layer.provideMerge(events.launch)
        )
      )
    );
  });

  it.effect("count an uncaught error, and leave it to who had it", () => {
    const { launch, names } = server();
    const host = globalThis as { ErrorUtils?: unknown };
    const seen: unknown[] = [];
    let handler = (error: unknown) => void seen.push(error);
    const mine = handler;
    host.ErrorUtils = {
      getGlobalHandler: () => handler,
      setGlobalHandler: (next: typeof handler) => {
        handler = next;
      },
    };

    return Effect.gen(function* () {
      yield* Effect.gen(function* () {
        yield* aMoment;
        handler("a marked meal name");
        yield* aMoment;
        expect(names()).toContain("js_error unhandled_js error");
      }).pipe(Effect.provide(launch));

      expect([seen, handler === mine]).toStrictEqual([
        ["a marked meal name"],
        true,
      ]);
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          delete host.ErrorUtils;
        })
      )
    );
  });
});
