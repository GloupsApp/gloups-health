import { mock, spyOn } from "bun:test";
import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";

import { sanitizeCrashEvent } from "@gloups/shared/observability/mobile";

import { mobileTelemetryBatchSchema } from "../../mobile/telemetry-schema";

const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 0;
let subscriptions = 0;
let removals = 0;
let appStateListener: ((state: string) => void) | undefined;

mock.module("react-native", () => ({
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      subscriptions += 1;
      appStateListener = listener;

      return {
        remove: () => {
          removals += 1;
        },
      };
    },
    currentState: "active",
  },
  Platform: { OS: "ios" },
}));

let crashInitializations = 0;
let scrubCrash: typeof sanitizeCrashEvent | undefined;
const capturedErrors: Error[] = [];

mock.module("@sentry/react-native", () => ({
  captureException: (error: Error) => {
    capturedErrors.push(error);
  },
  init: (options: { beforeSend: typeof sanitizeCrashEvent }) => {
    crashInitializations += 1;
    scrubCrash = options.beforeSend;
  },
}));

globalThis.requestAnimationFrame = (frameHandler) => {
  nextFrame += 1;
  frames.set(nextFrame, frameHandler);

  return nextFrame;
};

globalThis.cancelAnimationFrame = (frame) => {
  if (frame !== null && frame !== undefined) {
    frames.delete(frame);
  }
};

const intervals = spyOn(globalThis, "setInterval");
const clearedIntervals = spyOn(globalThis, "clearInterval");

const requests: {
  init: Parameters<typeof fetch>[1];
  input: Parameters<typeof fetch>[0];
}[] = [];

Object.defineProperty(globalThis, "fetch", {
  value: (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1]
  ) => {
    requests.push({ init, input });

    return Promise.resolve(new Response('{"accepted":true}', { status: 202 }));
  },
});

const originalErrors: Error[] = [];

const originalHandler = (error: Error) => {
  originalErrors.push(error);
};

let currentHandler: (error: Error, fatal?: boolean) => void = originalHandler;

Object.assign(globalThis, {
  ErrorUtils: {
    getGlobalHandler: () => currentHandler,
    setGlobalHandler: (handler: typeof currentHandler) => {
      currentHandler = handler;
    },
  },
});

const { createCrashReporting } =
  await import("@gloups/shared/observability/mobile/crashes");

const { createMobileTelemetry } =
  await import("@gloups/shared/observability/mobile/telemetry");

assert.equal(crashInitializations, 0);

const disabled = createMobileTelemetry({
  apiUrl: undefined,
  enabled: false,
  release: "synthetic.disabled",
});

disabled.startTelemetry()();

disabled.telemetry("journey", "account_refresh", "success");

disabled.flushTelemetry();

assert.equal(frames.size, 0);

assert.equal(intervals.mock.calls.length, 0);

assert.equal(subscriptions, 0);

assert.equal(requests.length, 0);

assert.equal(currentHandler, originalHandler);

const runtime = createMobileTelemetry({
  apiUrl: "https://api.example.test/unused-prefix",
  enabled: true,
  release: "synthetic.enabled",
});

const stop = runtime.startTelemetry();

runtime.startTelemetry()();

assert.equal(subscriptions, 1);

assert.equal(frames.size, 1);

assert.equal(intervals.mock.calls.length, 1);

assert.notEqual(currentHandler, originalHandler);

runtime.telemetry("journey", "account_refresh", "success", 12.7);

frames.get(nextFrame)?.(0);

appStateListener?.("background");

await nextTurn();

const error = new Error("Synthetic private exception text");

currentHandler(error);

await nextTurn();

stop();

assert.equal(frames.size, 0);

assert.equal(clearedIntervals.mock.calls.length, 1);

assert.equal(removals, 1);

assert.equal(currentHandler, originalHandler);

assert.deepEqual(originalErrors, [error]);

assert.equal(requests.length, 2);

const events = requests.flatMap(({ init, input }) => {
  assert.equal(input, "https://api.example.test/api/telemetry/mobile");
  assert.ok(init);
  assert.equal(init.credentials, "omit");
  assert.deepEqual(init.headers, { "content-type": "application/json" });

  return mobileTelemetryBatchSchema.parse(JSON.parse(String(init.body))).events;
});

assert.deepEqual(
  events.map((event) => event.name),
  ["journey", "startup", "js_error"]
);

assert.equal(events[0]?.durationMs, 13);

assert.ok(
  events.every(
    (event) => event.platform === "ios" && event.release === "synthetic.enabled"
  )
);

assert.doesNotMatch(JSON.stringify(events), /private exception/u);

createCrashReporting({
  dsn: undefined,
  enabled: true,
  release: "synthetic.disabled",
}).captureRenderError(error);

createCrashReporting({
  dsn: "https://public@example.test/1",
  enabled: false,
  release: "synthetic.disabled",
}).captureRenderError(error);

assert.equal(crashInitializations, 0);

assert.equal(capturedErrors.length, 0);

createCrashReporting({
  dsn: "https://public@example.test/1",
  enabled: true,
  release: "synthetic.enabled",
}).captureRenderError(error);

assert.equal(crashInitializations, 1);

assert.equal(scrubCrash, sanitizeCrashEvent);

assert.deepEqual(capturedErrors, [error]);
