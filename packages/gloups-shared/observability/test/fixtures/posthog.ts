import { mock, spyOn } from "bun:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { gunzipSync } from "node:zlib";

import type { ProductScreen } from "@gloups/shared/observability/mobile/posthog";
import { z } from "zod";

const appRequire = createRequire(import.meta.url);
const sdkRequire = createRequire(appRequire.resolve("posthog-react-native"));
let storageCalls = 0;
const listeners: ((state: string) => void)[] = [];

interface NativeStyle {
  [key: string]: number | string | NativeStyle;
}

const mockNativeModule = <Exports extends object>(
  name: string,
  factory: () => Exports
) => {
  for (const path of new Set([
    appRequire.resolve(name),
    sdkRequire.resolve(name),
  ])) {
    mock.module(path, factory);
  }
};

mockNativeModule("react-native", () => ({
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      listeners.push(listener);

      return { remove: () => listeners.splice(listeners.indexOf(listener), 1) };
    },
    currentState: "active",
  },
  Dimensions: { get: () => ({ height: 2560, width: 1440 }) },
  Linking: {
    getInitialURL: () => Promise.resolve("gloups-health://private-token"),
  },
  Platform: {
    OS: "ios",
    Version: "synthetic-private-os-version",
    constants: { reactNativeVersion: { major: 0, minor: 88, patch: 1 } },
    select: (options: { default?: object }) => options.default,
  },
  StyleSheet: { create: (styles: Record<string, NativeStyle>) => styles },
  View: () => null,
}));

mockNativeModule("expo-application", () => ({
  applicationId: "synthetic-private-application-id",
  applicationName: "synthetic-private-application-name",
  nativeApplicationVersion: "synthetic-private-app-version",
  nativeBuildVersion: "synthetic-private-app-build",
}));

mockNativeModule("expo-device", () => ({
  isDevice: true,
  manufacturer: "synthetic-private-manufacturer",
  modelName: "synthetic-private-device-model",
  osName: "synthetic-private-os",
  osVersion: "synthetic-private-os-version",
}));

mockNativeModule("expo-localization", () => ({
  getCalendars: () => [{ timeZone: "synthetic-private-time-zone" }],
  getLocales: () => [{ languageTag: "synthetic-private-language" }],
}));

mockNativeModule("expo-file-system", () => ({
  documentDirectory: "synthetic-private-storage-directory",
  readAsStringAsync: () => {
    storageCalls += 1;

    return Promise.resolve("{}");
  },
  writeAsStringAsync: () => {
    storageCalls += 1;

    return Promise.resolve();
  },
}));

const originalHandler = () => {
  // The SDK must preserve this existing native handler without wrapping it.
};

let errorHandler = originalHandler;

Object.assign(globalThis, {
  ErrorUtils: {
    getGlobalHandler: () => errorHandler,
    setGlobalHandler: (handler: typeof originalHandler) => {
      errorHandler = handler;
    },
  },
});

const wireEvent = z.strictObject({
  distinct_id: z.uuid(),
  event: z.literal("$screen"),
  properties: z.strictObject({
    $geoip_disable: z.literal(true),
    $lib: z.literal("posthog-react-native"),
    $lib_version: z.literal("4.85.1"),
    $process_person_profile: z.literal(false),
    $screen_name: z.enum([
      "account",
      "verified",
      "reset-password",
      "auth-complete",
    ]),
    analytics_source: z.literal("react-native"),
    environment: z.literal("test"),
    platform: z.literal("ios"),
    release: z.literal("posthog-direct.synthetic.1"),
    service: z.literal("gloups-mobile"),
  }),
  timestamp: z.iso.datetime(),
  uuid: z.uuid(),
});

const events: z.infer<typeof wireEvent>[] = [];
const payloads: string[] = [];
let status = 200;

const waitForScreens = async (
  count: number,
  deadline: number
): Promise<void> => {
  if (events.length >= count) {
    return;
  }

  assert.ok(
    Date.now() < deadline,
    "Synthetic collector did not receive screens"
  );
  await delay(10);
  await waitForScreens(count, deadline);
};

const collector = Bun.serve({
  fetch: async (request) => {
    const data = Buffer.from(await request.arrayBuffer());

    const text = (
      request.headers.get("content-encoding") === "gzip"
        ? gunzipSync(data)
        : data
    ).toString("utf-8");

    payloads.push(text);

    const batch = z
      .object({ batch: z.array(wireEvent) })
      .parse(JSON.parse(text));

    events.push(...batch.batch);

    return Response.json(
      status === 200 ? {} : { error: "synthetic-private-collector-response" },
      { status }
    );
  },
  hostname: "127.0.0.1",
  port: 0,
});

const send = globalThis.fetch;

const requests: { credentials: RequestCredentials | undefined; url: string }[] =
  [];

Object.defineProperty(globalThis, "fetch", {
  configurable: true,
  value: (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1]
  ) => {
    requests.push({ credentials: init?.credentials, url: String(input) });
    assert.equal(new Headers(init?.headers).get("cookie"), null);
    assert.equal(new Headers(init?.headers).get("authorization"), null);

    return send(input, init);
  },
});

const observedFetch = globalThis.fetch;
const output: unknown[][] = [];

const errors = spyOn(console, "error").mockImplementation(
  (...args: unknown[]) => {
    output.push(args);
  }
);

const warnings = spyOn(console, "warn").mockImplementation(
  (...args: unknown[]) => {
    output.push(args);
  }
);

const { default: NativePostHog } = await import("posthog-react-native");
const sdkClients: InstanceType<typeof NativePostHog>[] = [];

class ObservedPostHog extends NativePostHog {
  constructor(...args: ConstructorParameters<typeof NativePostHog>) {
    super(...args);
    sdkClients.push(this);
  }
}

mock.module(appRequire.resolve("posthog-react-native"), () => ({
  default: ObservedPostHog,
}));

const { createProductAnalytics } =
  await import("@gloups/shared/observability/mobile/posthog");

const { createTelemetryQueue } =
  await import("@gloups/shared/observability/mobile");

const context = {
  environment: "test",
  platform: "ios",
  release: "posthog-direct.synthetic.1",
} as const;

const analytics = createProductAnalytics({
  ...context,
  enabled: true,
  host: collector.url.origin,
  token: "synthetic-project-token",
});

const [client] = sdkClients;

assert.ok(client, "Public factory must construct the real SDK adapter");

try {
  await client.ready();
  assert.equal(globalThis.fetch, observedFetch);
  assert.equal(errorHandler, originalHandler);
  assert.equal(storageCalls, 0);
  assert.equal(requests.length, 0);

  client.register({
    $device_id: "synthetic-private-device-id",
    $session_id: "synthetic-private-session-id",
    email: "synthetic-private@example.test",
    health: "synthetic-private-health-content",
  });

  const sdkIdentity = client.getDistinctId();
  const sdkSession = client.getSessionId();
  await client.screen("account", {
    $set: { email: "synthetic-private@example.test" },
    authorization: "synthetic-private-credentials",
    route: "/reset-password?token=synthetic-private-reset-token",
  });
  analytics.captureScreen("reset-password");
  await client.screen("auth-complete/synthetic-private-callback-token");
  client.capture("MOBILE_EVENT", { operation: "auth_sign_in" });
  await client.flush();

  assert.equal(events.length, 2);
  assert.deepEqual(
    events.map((event) => event.properties.$screen_name),
    ["account", "reset-password"]
  );
  assert.equal(new Set(events.map((event) => event.distinct_id)).size, 2);

  for (const event of events) {
    assert.equal(event.distinct_id, event.uuid);
  }

  assert.ok(!payloads.join("").includes(sdkIdentity));
  assert.ok(!payloads.join("").includes(sdkSession));
  assert.doesNotMatch(
    payloads.join(""),
    /synthetic-private|\$session_id|\$device_id|\$set|MOBILE_EVENT/u
  );
  // SAFETY: JavaScript callers can bypass the screen union; verify rejection.
  analytics.captureScreen(
    "auth-complete/synthetic-private-attempt" as ProductScreen
  );
  await analytics.flush();
  assert.equal(events.length, 2);

  const disabled = createProductAnalytics({
    ...context,
    enabled: false,
    host: collector.url.origin,
    token: "synthetic-project-token",
  });

  disabled.captureScreen("verified");
  await disabled.flush();

  const invalid = createProductAnalytics({
    ...context,
    enabled: true,
    host: "https://user:synthetic-private-password@example.test/path?token=private",
    token: "synthetic-project-token",
  });

  invalid.captureScreen("verified");
  await invalid.flush();
  assert.equal(sdkClients.length, 1);
  assert.equal(requests.length, 1);

  const apiBodies: string[] = [];

  const operational = createTelemetryQueue({
    endpoint: "https://api.example.test/api/telemetry/mobile",
    fetch: (_input, init) => {
      apiBodies.push(String(init?.body));

      return Promise.resolve(
        Response.json({ accepted: true }, { status: 202 })
      );
    },
  });

  operational.enqueue({
    name: "journey",
    operation: "auth_sign_in",
    outcome: "success",
    platform: "ios",
    release: context.release,
    timestamp: new Date().toISOString(),
  });
  await operational.flush();
  operational.stop();
  assert.equal(apiBodies.length, 1);
  assert.ok(!apiBodies.join("").includes("$screen"));
  assert.equal(events.length, 2);

  status = 400;

  await Promise.all(
    Array.from({ length: 20 }, () => client.screen("verified"))
  );
  await waitForScreens(22, Date.now() + 5000);

  await client.flush();
  await client.screen("auth-complete");

  for (const listener of listeners) {
    listener("background");
  }

  await client.flush();
  assert.equal(events.length, 23);
  assert.deepEqual(output, []);
  assert.equal(storageCalls, 0);
  assert.equal(errorHandler, originalHandler);
  assert.equal(globalThis.fetch, observedFetch);

  for (const request of requests) {
    assert.equal(request.credentials, "omit");
    assert.equal(request.url, `${collector.url.origin}/batch/`);
  }
} finally {
  await client.flush();
  await client.shutdown(1000);
  await collector.stop(true);
  errors.mockRestore();
  warnings.mockRestore();
}
