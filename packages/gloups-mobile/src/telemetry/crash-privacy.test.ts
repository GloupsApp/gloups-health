import type { ErrorEvent } from "@sentry/react-native";

import { sanitizeCrashEvent } from "./crash-privacy";

test("crash reports preserve source-map evidence while discarding credential-bearing context", () => {
  const event: ErrorEvent = {
    breadcrumbs: [{ message: "secret-screen-text" }],
    contexts: { account: { accessToken: "secret-access-token" } },
    debug_meta: {
      images: [
        {
          code_file: "app:///main.jsbundle?token=secret",
          debug_id: "7b142aa6-973f-48e2-9ba1-ba9675867b6d",
          type: "sourcemap",
        },
      ],
    },
    event_id: "7b142aa6973f48e29ba1ba9675867b6d",
    exception: {
      values: [
        {
          mechanism: {
            data: { input: "secret-password" },
            handled: false,
            type: "onerror",
          },
          stacktrace: {
            frames: [
              {
                abs_path: "/private/user/secret-home/main.jsbundle",
                colno: 12_345,
                context_line: "secret-source-context",
                filename:
                  "app:///private/user/secret-home/main.jsbundle?token=secret",
                function: "performAuthAction",
                lineno: 1,
                module_metadata: { auth: "secret-metadata" },
                vars: { password: "secret-password" },
              },
            ],
          },
          type: "TypeError",
          value: "secret-email@example.test",
        },
      ],
    },
    extra: { payload: "secret-health-payload" },
    message: "secret-password",
    release: "mobile.synthetic.1",
    request: {
      headers: { cookie: "secret-cookie" },
      url: "https://api.example.test/reset?token=secret",
    },
    threads: {
      values: [{ name: "secret-thread-name", stacktrace: { frames: [] } }],
    },
    type: undefined,
    user: { email: "synthetic@example.test", id: "secret-user" },
  };

  const clean = sanitizeCrashEvent(event);
  expect(JSON.stringify(clean)).not.toMatch(
    /secret|synthetic@example|cookie|password|accessToken/u
  );
  expect(clean.exception?.values?.[0]?.type).toEqual("TypeError");
  expect(clean.exception?.values?.[0]?.stacktrace?.frames?.[0]).toEqual({
    colno: 12_345,
    filename: "app:///main.jsbundle",
    function: "performAuthAction",
    lineno: 1,
  });
  expect(clean.debug_meta?.images?.[0]?.debug_id).toEqual(
    "7b142aa6-973f-48e2-9ba1-ba9675867b6d"
  );
  expect(clean.release).toEqual("mobile.synthetic.1");
  expect(event.user?.email).toEqual("synthetic@example.test");
});

test("network URL path credentials never become crash frame filenames", () => {
  const token = "e2f729bf-2045-4b32-84d3-d154e565ab93";

  const clean = sanitizeCrashEvent({
    exception: {
      values: [
        {
          stacktrace: {
            frames: [
              {
                filename: `https://api.example.test/api/auth/reset-password/${token}`,
              },
            ],
          },
        },
      ],
    },
    type: undefined,
  });

  expect(JSON.stringify(clean)).not.toMatch(new RegExp(token, "u"));
});

test("a stackless native rejection carries its identifier-shaped code in the type, never its message", () => {
  const original = Object.assign(new Error("secret-health-message"), {
    code: "ERR_UNAVAILABLE",
    name: "CodedError",
  });

  const event: ErrorEvent = {
    exception: {
      values: [
        { type: "LinkedCause", value: "secret-cause" },
        {
          mechanism: { handled: true, type: "onunhandledrejection" },
          stacktrace: { frames: [] },
          type: "CodedError",
          value: "secret-health-message",
        },
      ],
    },
    type: undefined,
  };

  const clean = sanitizeCrashEvent(event, { originalException: original });

  // The server redacts any "value", so the code must not live there.
  expect(clean.exception?.values?.map((exception) => exception.type)).toEqual([
    "LinkedCause",
    "CodedError(ERR_UNAVAILABLE)",
  ]);
  expect(clean.exception?.values?.[1]).not.toHaveProperty("value");
  expect(JSON.stringify(clean)).not.toMatch(/secret/u);
});

/** A bare error whose type would carry a code, were one kept. */
const uncodedEvent = (): ErrorEvent => ({
  exception: { values: [{ type: "Error", value: "secret" }] },
  type: undefined,
});

test("codes that are not identifiers never leave the phone", () => {
  const originals = [
    { code: "synthetic@example.test" },
    { code: "has spaces in it" },
    { code: { nested: "secret" } },
    "secret string rejection",
    undefined,
  ];

  for (const originalException of originals) {
    expect(
      sanitizeCrashEvent(uncodedEvent(), { originalException }).exception
        ?.values?.[0]?.type
    ).toEqual("Error");
  }

  expect(
    sanitizeCrashEvent(uncodedEvent(), { originalException: { code: -1009 } })
      .exception?.values?.[0]?.type
  ).toEqual("Error(-1009)");
});
