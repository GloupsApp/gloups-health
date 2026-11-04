import { mock, spyOn, test } from "bun:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { setImmediate } from "node:timers/promises";

import { appleHealthBatchSchema } from "@gloups/shared/contracts";
import type { AppleHealthBatch } from "@gloups/shared/contracts";
import type { AppleHealthNativePage } from "@mobile/apple-health-pages";

const appRequire = createRequire(import.meta.url);

const sdkRequire = createRequire(
  appRequire.resolve("@better-auth/expo/client")
);

const mockNativeModule = <Exports extends object>(
  name: string,
  factory: () => Exports
) => {
  // Bun may install separate peer instances of Expo modules for the SDK.
  for (const path of new Set([
    appRequire.resolve(name),
    sdkRequire.resolve(name),
  ])) {
    mock.module(path, factory);
  }
};

const values = new Map<string, string>();
let failWrites = false;

let browserMode:
  | "success"
  | "cancel"
  | "provider-error"
  | "wrong-callback"
  | "held" = "success";

let browserRelease = Promise.withResolvers<undefined>();
let browserOpened = Promise.withResolvers<undefined>();
let requireSessionCookie = false;
const appStateListeners = new Set<(status: "active" | "background") => void>();

const firstAccount = "00000000-0000-4000-8000-000000000001";
const secondAccount = "00000000-0000-4000-8000-000000000002";
const healthDevice = "00000000-0000-4000-8000-000000000003";
const healthSince = "2026-06-02T00:00:00Z";

const healthPage = {
  added: [
    {
      endsAt: "2026-06-02T08:00:00Z",
      id: "00000000-0000-4000-8000-000000000004",
      recordedAt: null,
      source: { id: "test.watch", name: "Synthetic watch", productType: null },
      stage: "asleep",
      startsAt: healthSince,
      timeZone: "Etc/UTC",
    },
  ] satisfies Extract<AppleHealthBatch, { stream: "sleep" }>["added"],
  anchor: "synthetic-anchor",
  hasMore: false,
  removed: [],
  state: "changes",
} satisfies AppleHealthNativePage;

type HealthStream = AppleHealthBatch["stream"];

const fixtureStreams = [
  "sleep",
  "steps",
  "active_energy",
  "exercise",
  "workout",
] as const satisfies readonly HealthStream[];

const unchangedHealthPage = (stream: HealthStream) =>
  ({
    added: [],
    anchor: `synthetic-${stream}`,
    hasMore: false,
    removed: [],
    state: "changes",
  }) satisfies AppleHealthNativePage;

const healthSyncCookies: string[] = [];
const healthSyncBatches: AppleHealthBatch[] = [];
const healthPermissionRequests: (readonly HealthStream[])[] = [];

let readHealth: (stream: HealthStream) => Promise<AppleHealthNativePage> = () =>
  Promise.resolve(healthPage);

mock.module("expo", () => ({
  requireOptionalNativeModule: () => ({
    isAvailable: () => true,
    readChanges: (stream: HealthStream) => readHealth(stream),
    requestAccess: (streams: readonly HealthStream[]) => {
      healthPermissionRequests.push(streams);

      return Promise.resolve();
    },
  }),
}));

mockNativeModule("expo-crypto", () => ({ randomUUID: () => "synthetic-flow" }));

mockNativeModule("expo-web-browser", () => ({
  openAuthSessionAsync: async (url: string, callbackURL: string) => {
    assert.ok(url.includes("/api/auth/expo-authorization-proxy?"));
    assert.ok(callbackURL.startsWith("gloups-health://auth-complete/"));
    browserOpened.resolve(undefined);

    if (browserMode === "held") {
      await browserRelease.promise;
    }

    if (browserMode === "cancel") {
      return { type: "cancel" };
    }

    const returned = new URL(
      browserMode === "wrong-callback"
        ? "gloups-health://auth-complete/another-flow"
        : callbackURL
    );

    returned.searchParams.set(
      "cookie",
      "gloups.session_token=browser-session; Max-Age=604800; Path=/"
    );

    if (browserMode === "provider-error") {
      returned.searchParams.set("error", "account_not_linked");
    }

    return { type: "success", url: returned.toString() };
  },
}));

mockNativeModule("react-native", () => ({
  AppState: {
    addEventListener: (
      _event: string,
      listener: (status: "active" | "background") => void
    ) => {
      appStateListeners.add(listener);

      return { remove: () => appStateListeners.delete(listener) };
    },
  },
  Platform: { OS: "ios" },
}));

mockNativeModule("expo-constants", () => ({
  default: { expoConfig: { scheme: "gloups-health" } },
}));

mockNativeModule("expo-linking", () => ({
  createURL: (path: string) => `gloups-health://${path}`,
}));

mockNativeModule("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: () => {} }),
}));

mockNativeModule("expo-secure-store", () => ({
  getItem: (key: string) => values.get(key) ?? null,
  getItemAsync: (key: string) => Promise.resolve(values.get(key) ?? null),
  setItem: (key: string, value: string) => {
    values.set(key, value);
  },
  setItemAsync: (key: string, value: string) => {
    if (failWrites) {
      return Promise.reject(new Error("Synthetic native storage failure"));
    }

    values.set(key, value);

    return Promise.resolve();
  },
}));

Object.defineProperty(globalThis, "__DEV__", {
  configurable: true,
  value: true,
});

interface NativeReader {
  result: string | null;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  readAsText: (blob: Blob) => void;
}

interface NativeXhr {
  readyState: number;
  response: Blob | null;
  responseType: string;
  responseURL: string;
  status: number;
  statusText: string;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
  onreadystatechange: (() => void) | null;
  open: (method: string, url: string) => void;
  setRequestHeader: (name: string, value: string) => void;
  getAllResponseHeaders: () => string;
  send: (body?: string | null) => void;
  abort: () => void;
}

let holdNextRead = false;
let remoteSignOutSucceeds = false;
let sessionToken = "stale";
let xhrAborts = 0;
let nativeRequests = 0;
let holdNextResponse = false;
let delayedResponse = Promise.withResolvers<() => void>();
let delayedRead = Promise.withResolvers<() => Promise<void>>();

// Model the native I/O boundary only; the real installed fetch, Response,
// Better Auth client, Expo cookie hook and managed storage remain in use.
const NativeFileReader = function NativeFileReader() {
  const reader: NativeReader = {
    onerror: null,
    onload: null,
    readAsText: (blob) => {
      const finish = async () => {
        reader.result = await blob.text();
        reader.onload?.();
      };

      if (holdNextRead) {
        holdNextRead = false;
        delayedRead.resolve(finish);
      } else {
        void finish();
      }
    },
    result: null,
  };

  return reader;
};

const healthPath = "/api/companion/apple-health";
const todaySelection = { date: "2026-06-02", timeZone: "Etc/UTC" };
const sleepPath = `${healthPath}/sleep/Etc%2FUTC`;
const dailyPath = `${healthPath}/movement/${todaySelection.date}/Etc%2FUTC`;
let todayRequests: string[] | null = null;
let rejectDailyView = false;

const nativeHealthView = (path: string) => {
  const summary = {
    lastImportedAt: null,
    settingsRevision: 1,
    sourceRevision: `synthetic:${healthSyncCookies.length}`,
    state: "ready",
  };

  if (path === sleepPath) {
    return { ...summary, night: null };
  }

  if (rejectDailyView) {
    return { state: "invalid" };
  }

  const stepBatch = healthSyncBatches.findLast(
    ({ stream }) => stream === "steps"
  );

  const steps =
    stepBatch?.stream === "steps" ? stepBatch.added.at(-1) : undefined;

  return {
    ...summary,
    ...todaySelection,
    activeEnergy: null,
    exercise: null,
    importWindow: null,
    incomplete: true,
    steps: steps ? { sources: [steps.source], value: steps.value } : null,
    workouts: [],
    workoutsImportedAt: null,
  };
};

const nativeResponse = (
  url: string,
  token: string,
  cookie: string,
  body: string | null | undefined
) => {
  const path = new URL(url).pathname;

  if (path === "/api/me" || path.startsWith(healthPath)) {
    todayRequests?.push(path);
  }

  if (path === "/api/me") {
    return {
      account: {
        id: token === "health-current" ? secondAccount : firstAccount,
      },
      user: {
        email: "native@example.test",
        emailVerified: true,
        name: "Synthetic",
      },
    };
  }

  if (path === sleepPath || path === dailyPath) {
    return nativeHealthView(path);
  }

  if (path.startsWith(healthPath)) {
    if (path.endsWith("/sync")) {
      assert.ok(body);
      healthSyncBatches.push(appleHealthBatchSchema.parse(JSON.parse(body)));
      healthSyncCookies.push(cookie);
    }

    return {
      connection: {
        cursors:
          todayRequests === null
            ? []
            : fixtureStreams.map((stream) => ({
                anchor: unchangedHealthPage(stream).anchor,
                importedAt: healthSince,
                readable: true,
                revision: 1,
                since: healthSince,
                stream,
              })),
        deviceId: healthDevice,
        generation: "00000000-0000-4000-8000-000000000005",
        phase: "active",
        since: healthSince,
      },
      settingsRevision: 1,
      state: "available",
      storageGranted: true,
    };
  }

  if (/\/(?:sign-in\/social|link-social)$/u.test(url)) {
    return {
      redirect: false,
      url: "https://provider.example.test/authorize?state=synthetic-state",
    };
  }

  if (url.endsWith("/sign-out")) {
    return { success: true };
  }

  if (requireSessionCookie && !cookie) {
    return null;
  }

  return {
    session: { expiresAt: "2030-01-01T00:00:00Z", id: "session", token },
    user: {
      email: "native@example.test",
      emailVerified: true,
      id: "user",
      name: "Synthetic",
    },
  };
};

const NativeXMLHttpRequest = function NativeXMLHttpRequest() {
  const token = sessionToken;
  let requestCookie = "";

  const xhr: NativeXhr = {
    abort: () => {
      xhrAborts += 1;
      xhr.onabort?.();
    },
    getAllResponseHeaders: () =>
      `content-type: application/json\r\n${/\/(?:sign-in\/social|link-social)$/u.test(xhr.responseURL) || (requireSessionCookie && !requestCookie) ? "" : `set-cookie: gloups.session_token=${token}; Max-Age=604800; Path=/\r\n`}`,
    onabort: null,
    onerror: null,
    onload: null,
    onreadystatechange: null,
    open: (_method, url) => {
      xhr.responseURL = url;
    },
    readyState: 0,
    response: null,
    responseType: "",
    responseURL: "",
    send: (body) => {
      nativeRequests += 1;

      const response = new Blob(
        [
          JSON.stringify(
            nativeResponse(xhr.responseURL, token, requestCookie, body)
          ),
        ],
        { type: "application/json" }
      );

      const finish = () => {
        xhr.readyState = 4;
        xhr.onreadystatechange?.();
        const signingOut = xhr.responseURL.endsWith("/sign-out");

        if (signingOut && !remoteSignOutSucceeds) {
          xhr.onerror?.();

          return;
        }

        xhr.response = response;
        xhr.onload?.();
      };

      if (holdNextResponse) {
        holdNextResponse = false;
        delayedResponse.resolve(finish);
      } else {
        finish();
      }
    },
    setRequestHeader: (name, value) => {
      if (name.toLowerCase() === "cookie") {
        requestCookie = value;
      }
    },
    status: 200,
    statusText: "OK",
  };

  return xhr;
};

Object.defineProperty(globalThis, "FileReader", {
  configurable: true,
  value: NativeFileReader,
});

Object.defineProperty(globalThis, "XMLHttpRequest", {
  configurable: true,
  value: NativeXMLHttpRequest,
});

const nativeFetch = await import("whatwg-fetch");

Object.assign(globalThis, {
  Headers: nativeFetch.Headers,
  Request: nativeFetch.Request,
  Response: nativeFetch.Response,
  fetch: nativeFetch.fetch,
});

const { authClient, completeProviderAuth, SessionRetiredError, signOut } =
  await import("@mobile/auth-client");

const { openHealthSession, syncAppleHealth } =
  await import("@mobile/apple-health-sync");

const { createTodayAppleHealthStore } =
  await import("@mobile/today-apple-health-store");

const { createAccountStore } = await import("@mobile/use-account");

const { performAuthAction, performSocialAction } =
  await import("@mobile/auth-actions");

const telemetryModule = await import("@mobile/telemetry");

test("a response arriving after sign-out is rejected without native Response.json support", async () => {
  assert.equal(Response.json, undefined);
  remoteSignOutSucceeds = true;
  holdNextResponse = true;
  delayedResponse = Promise.withResolvers<() => void>();
  const pending = authClient.getSession();

  const rejected = assert.rejects(pending, SessionRetiredError);

  const finish = await delayedResponse.promise;
  await signOut();
  finish();
  await rejected;
  assert.equal(await authClient.getCookie(), "");
});

test.each(["auth_sign_in", "provider_sign_in"] as const)(
  "retired %s responses retain their journey outcome without restoring credentials",
  async (operation) => {
    remoteSignOutSucceeds = true;
    holdNextResponse = true;
    delayedResponse = Promise.withResolvers<() => void>();
    const recorded = spyOn(telemetryModule, "telemetry");

    try {
      const pending =
        operation === "auth_sign_in"
          ? performAuthAction({
              email: "native@example.test",
              mode: "sign-in",
              name: "",
              password: "synthetic-password",
              resetToken: null,
            })
          : performSocialAction("google");

      const finish = await delayedResponse.promise;
      await signOut();
      finish();
      await pending;

      const journeys = recorded.mock.calls.filter(
        ([name, nameOfOperation]) =>
          name === "journey" && nameOfOperation === operation
      );

      assert.equal(journeys.length, 1);
      assert.equal(journeys[0]?.[2], "session_retired");
      assert.equal(await authClient.getCookie(), "");
    } finally {
      recorded.mockRestore();
    }
  }
);

test.each([true, false])(
  "late native response cannot restore cookies after sign-out (remote confirmed: %s)",
  async (remoteConfirmed) => {
    remoteSignOutSucceeds = remoteConfirmed;
    sessionToken = "stale";
    holdNextRead = true;
    xhrAborts = 0;
    delayedRead = Promise.withResolvers<() => Promise<void>>();
    const controller = new AbortController();

    const request = authClient.getSession({
      fetchOptions: { signal: controller.signal },
    });

    const completed = request.then(
      (result) => result.data,
      () => null
    );

    const finishRead = await delayedRead.promise;

    // This is the same cancellation the hook performs on background/sign-out.
    // XHR is already complete, so its signal cannot cancel the FileReader.
    controller.abort();
    assert.equal(xhrAborts, 0);
    assert.equal(await signOut(), remoteConfirmed);
    assert.equal(await authClient.getCookie(), "");
    await finishRead();
    assert.equal(await completed, null);
    assert.equal(await authClient.getCookie(), "");

    sessionToken = "current";
    const current = await authClient.getSession();
    assert.equal(current.error, null);
    assert.equal(await authClient.getCookie(), "gloups.session_token=current");
    await signOut();
  }
);

test("a native storage failure cannot be reported as successful local sign-out", async () => {
  remoteSignOutSucceeds = false;
  sessionToken = "current";
  await authClient.getSession();
  assert.equal(await authClient.getCookie(), "gloups.session_token=current");

  const errors = spyOn(console, "error").mockImplementation(() => {});
  failWrites = true;

  try {
    await assert.rejects(signOut(), /Local credentials could not be cleared/u);
  } finally {
    failWrites = false;
    errors.mockRestore();
    await signOut();
  }

  assert.equal(await authClient.getCookie(), "");
});

test.each(["apple", "google"] as const)(
  "%s browser completion establishes an API session through managed native storage",
  async (provider) => {
    requireSessionCookie = true;
    failWrites = false;
    remoteSignOutSucceeds = true;
    await signOut();
    browserMode = "success";
    sessionToken = "browser-session";
    const result = await completeProviderAuth(provider);
    assert.equal(result.completed, true);
    assert.equal(
      await authClient.getCookie(),
      "gloups.session_token=browser-session"
    );
    await signOut();
  }
);

test.each(["cancel", "provider-error", "wrong-callback"] as const)(
  "native %s keeps the person signed out and offers a retry",
  async (mode) => {
    await signOut();
    browserMode = mode;
    const result = await completeProviderAuth("google");
    assert.equal(result.completed, false);
    assert.equal(await authClient.getCookie(), "");
  }
);

test("a browser completion after sign-out cannot restore a retired account", async () => {
  await signOut();
  browserMode = "held";
  browserOpened = Promise.withResolvers<undefined>();
  browserRelease = Promise.withResolvers<undefined>();
  const pending = completeProviderAuth("apple");
  await browserOpened.promise;
  await signOut();
  browserRelease.resolve(undefined);
  const result = await pending;
  assert.equal(result.completed, false);
  assert.equal(await authClient.getCookie(), "");
});

const signIn = async (token: string) => {
  sessionToken = token;

  const { signedIn } = await performAuthAction({
    email: `${token}@example.test`,
    mode: "sign-in",
    name: "",
    password: "synthetic-password",
    resetToken: null,
  });

  assert.equal(signedIn, true);
};

test("a pending Apple Health read cannot import after switching accounts", async () => {
  const readStarted = Promise.withResolvers<undefined>();
  const readResult = Promise.withResolvers<typeof healthPage>();
  const immediateRead = readHealth;
  const readCookiePolicy = requireSessionCookie;
  requireSessionCookie = false;
  remoteSignOutSucceeds = true;
  values.set("gloups.apple-health.device", healthDevice);

  try {
    await signOut();
    await signIn("health-previous");

    const previous = await openHealthSession(
      firstAccount,
      new AbortController().signal
    );

    const previousStatus = await previous.client.connection(previous.signal);

    readHealth = () => {
      readStarted.resolve(undefined);

      return readResult.promise;
    };

    const rejected = assert.rejects(
      syncAppleHealth(previous, previousStatus, {
        action: "read",
        streams: ["sleep"],
      }),
      SessionRetiredError
    );

    await readStarted.promise;
    await signOut();
    await signIn("health-current");
    readResult.resolve(healthPage);
    await rejected;
    assert.deepEqual(healthSyncCookies, []);

    const current = await openHealthSession(
      secondAccount,
      new AbortController().signal
    );

    const currentStatus = await current.client.connection(current.signal);

    assert.deepEqual(
      await syncAppleHealth(current, currentStatus, {
        action: "read",
        streams: ["sleep"],
      }),
      {
        state: "completed",
        streams: [{ state: "written", stream: "sleep" }],
      }
    );
    assert.deepEqual(healthSyncCookies, [
      "gloups.session_token=health-current",
    ]);
  } finally {
    readResult.resolve(healthPage);
    readHealth = immediateRead;
    healthSyncBatches.length = 0;
    healthSyncCookies.length = 0;
    await signOut();
    requireSessionCookie = readCookiePolicy;
  }
});

const withTodayHealth = async (
  verify: (testCase: {
    reads: HealthStream[];
    requests: string[];
    store: ReturnType<typeof createTodayAppleHealthStore>;
  }) => Promise<void>
) => {
  const store = createTodayAppleHealthStore(firstAccount, () =>
    assert.fail("Unexpected authentication error")
  );

  const readCookiePolicy = requireSessionCookie;
  const immediateRead = readHealth;
  const reads: HealthStream[] = [];
  const requests: string[] = [];
  requireSessionCookie = false;
  remoteSignOutSucceeds = true;
  values.set("gloups.apple-health.device", healthDevice);

  try {
    await signOut();
    await signIn("health-today");
    todayRequests = requests;
    readHealth = (stream) => {
      reads.push(stream);

      return Promise.resolve(unchangedHealthPage(stream));
    };

    await verify({ reads, requests, store });
  } finally {
    store.retire();
    todayRequests = null;
    rejectDailyView = false;
    readHealth = immediateRead;
    healthSyncBatches.length = 0;
    healthSyncCookies.length = 0;
    healthPermissionRequests.length = 0;
    await signOut();
    requireSessionCookie = readCookiePolicy;
  }
};

test("one Today focus reads each projection once when all HealthKit anchors are unchanged", async () => {
  await withTodayHealth(async ({ reads, requests, store }) => {
    await store.start(todaySelection);

    assert.deepEqual(
      requests.toSorted(),
      ["/api/me", `${healthPath}/connection`, dailyPath, sleepPath].toSorted()
    );
    assert.deepEqual(reads.toSorted(), fixtureStreams.toSorted());
    assert.deepEqual(healthPermissionRequests, []);
    assert.deepEqual(healthSyncCookies, []);
    assert.equal(store.getSnapshot().sleep?.view.state, "ready");
    assert.equal(store.getSnapshot().daily?.view.state, "ready");
    assert.equal(store.getSnapshot().pending, null);
  });
});

test("a failed Today stream keeps the action busy until a successful sibling writes and refreshes the daily view", async () => {
  await withTodayHealth(async ({ requests, store }) => {
    await store.start(todaySelection);
    requests.length = 0;

    const exercise = Promise.withResolvers<undefined>();

    const steps = Promise.withResolvers<AppleHealthNativePage>();

    readHealth = (stream) => {
      if (stream === "exercise") {
        exercise.resolve(undefined);

        return Promise.reject(new Error("Synthetic HealthKit error"));
      }

      return stream === "steps"
        ? steps.promise
        : Promise.resolve(unchangedHealthPage(stream));
    };

    const action = store.act("movement", "import");

    try {
      await exercise.promise;
      await setImmediate();

      assert.deepEqual(store.getSnapshot().pending, {
        action: "import",
        card: "movement",
        kind: "card",
      });
      assert.deepEqual(store.getSnapshot().failed, []);
      assert.deepEqual(healthSyncCookies, []);
      const cached = store.getSnapshot().daily?.view;
      assert.equal(
        cached?.state === "ready" && cached.sourceRevision,
        "synthetic:0"
      );

      await store.act("workouts", "import");
      assert.deepEqual(healthPermissionRequests, [
        ["steps", "active_energy", "exercise"],
      ]);

      steps.resolve({
        ...unchangedHealthPage("steps"),
        added: [
          {
            endsAt: "2026-06-02T08:01:00Z",
            id: "00000000-0000-4000-8000-000000000006",
            kind: "steps",
            recordedAt: null,
            source: {
              id: "test.watch",
              name: "Synthetic watch",
              productType: null,
            },
            startsAt: "2026-06-02T08:00:00Z",
            timeZone: "Etc/UTC",
            unit: "count",
            value: 36,
          },
        ],
        anchor: "new-steps",
      });
      await action;

      assert.deepEqual(healthSyncCookies, [
        "gloups.session_token=health-today",
      ]);
      assert.deepEqual(
        requests.toSorted(),
        [
          "/api/me",
          `${healthPath}/connection`,
          `${healthPath}/sync`,
          dailyPath,
          dailyPath,
        ].toSorted()
      );
      const updated = store.getSnapshot().daily?.view;
      assert.equal(
        updated?.state === "ready" && updated.sourceRevision,
        "synthetic:1"
      );
      assert.equal(updated?.state === "ready" && updated.steps?.value, 36);
      assert.deepEqual(store.getSnapshot().failed, ["movement"]);
      assert.equal(store.getSnapshot().pending, null);
    } finally {
      steps.resolve(unchangedHealthPage("steps"));
      await action;
    }
  });
});

test("retrying a failed daily read restores the shared Movement and Workouts view", async () => {
  await withTodayHealth(async ({ store }) => {
    rejectDailyView = true;
    await store.start(todaySelection);

    assert.equal(store.getSnapshot().daily, null);
    assert.equal(store.getSnapshot().failedViews.daily, true);

    rejectDailyView = false;
    await store.act("movement", "read");

    assert.equal(store.getSnapshot().daily?.view.state, "ready");
    assert.equal(store.getSnapshot().failedViews.daily, false);
    assert.deepEqual(store.getSnapshot().failed, []);
  });
});

const waitForAccount = (
  store: ReturnType<typeof createAccountStore>,
  status: "authenticated" | "signed-out" | "unavailable"
) => {
  if (store.getSnapshot().status === status) {
    return Promise.resolve();
  }

  const changed = Promise.withResolvers<undefined>();

  const unsubscribe = store.subscribe(() => {
    if (store.getSnapshot().status === status) {
      changed.resolve(undefined);
    }
  });

  return changed.promise.finally(unsubscribe);
};

const changeAppState = (status: "active" | "background") => {
  for (const listener of appStateListeners) {
    listener(status);
  }
};

test("the account subscription owns refresh, background redaction and foreground recovery", async () => {
  requireSessionCookie = false;
  const requestsBefore = nativeRequests;
  const listenersBefore = appStateListeners.size;
  const store = createAccountStore();
  assert.equal(nativeRequests, requestsBefore);
  assert.equal(appStateListeners.size, listenersBefore);
  const unsubscribe = store.subscribe(() => {});

  try {
    await waitForAccount(store, "authenticated");
    const account = store.getSnapshot();
    assert.equal(account.status, "authenticated");
    const masked = { accountId: account.data.account.id, status: "loading" };
    assert.equal(appStateListeners.size, listenersBefore + 1);
    changeAppState("background");
    assert.deepEqual(store.getSnapshot(), masked);

    changeAppState("active");
    await waitForAccount(store, "authenticated");

    holdNextRead = true;
    delayedRead = Promise.withResolvers<() => Promise<void>>();
    const refresh = store.refresh();
    const finish = await delayedRead.promise;
    changeAppState("background");
    await finish();
    await refresh;
    assert.deepEqual(store.getSnapshot(), masked);

    changeAppState("active");
    await waitForAccount(store, "authenticated");
  } finally {
    unsubscribe();
    await signOut();
  }

  assert.equal(appStateListeners.size, listenersBefore);
  const requestsAfter = nativeRequests;
  changeAppState("active");
  assert.equal(nativeRequests, requestsAfter);
});

test("unsubscribing retires an in-flight refresh before a later subscription", async () => {
  const listenersBefore = appStateListeners.size;
  const store = createAccountStore();
  const unsubscribe = store.subscribe(() => {});
  await waitForAccount(store, "authenticated");
  holdNextRead = true;
  delayedRead = Promise.withResolvers<() => Promise<void>>();
  const refresh = store.refresh();
  const finish = await delayedRead.promise;
  unsubscribe();
  assert.equal(appStateListeners.size, listenersBefore);

  const resubscribed = store.subscribe(() => {});

  try {
    await waitForAccount(store, "authenticated");
    const current = store.getSnapshot();
    await finish();
    await refresh;
    assert.equal(store.getSnapshot(), current);
  } finally {
    resubscribed();
    await signOut();
  }
});

test.each([true, false])(
  "the account subscription reports remote sign-out accurately (confirmed: %s)",
  async (confirmed) => {
    remoteSignOutSucceeds = confirmed;
    const store = createAccountStore();
    const unsubscribe = store.subscribe(() => {});

    try {
      await waitForAccount(store, "authenticated");
      holdNextRead = true;
      delayedRead = Promise.withResolvers<() => Promise<void>>();
      const refresh = store.refresh();
      const finish = await delayedRead.promise;
      await store.leave();
      await finish();
      await refresh;
      assert.deepEqual(store.getSnapshot(), {
        remoteSignOutUnconfirmed: !confirmed,
        status: "signed-out",
      });
      assert.equal(await authClient.getCookie(), "");
    } finally {
      unsubscribe();
    }
  }
);

test("the account subscription reports a local credential clearing failure as unavailable", async () => {
  const store = createAccountStore();
  const unsubscribe = store.subscribe(() => {});
  await waitForAccount(store, "authenticated");
  const account = store.getSnapshot();
  assert.equal(account.status, "authenticated");
  const errors = spyOn(console, "error").mockImplementation(() => {});
  failWrites = true;

  try {
    await store.leave();
    assert.deepEqual(store.getSnapshot(), {
      accountId: account.data.account.id,
      status: "unavailable",
    });
    assert.notEqual(await authClient.getCookie(), "");
  } finally {
    failWrites = false;
    errors.mockRestore();
    unsubscribe();
    await signOut();
  }
});
