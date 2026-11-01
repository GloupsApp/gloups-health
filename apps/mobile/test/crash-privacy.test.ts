import { test } from "bun:test";
import assert from "node:assert/strict";

import { sanitizeCrashEvent } from "@mobile/crash-privacy";
import type { ErrorEvent } from "@sentry/react-native";

import { injectCrashPrivacy } from "../plugins/with-native-crash-privacy";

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
  assert.doesNotMatch(
    JSON.stringify(clean),
    /secret|synthetic@example|cookie|password|accessToken/u
  );
  assert.equal(clean.exception?.values?.[0]?.type, "TypeError");
  assert.deepEqual(clean.exception?.values?.[0]?.stacktrace?.frames?.[0], {
    colno: 12_345,
    filename: "app:///main.jsbundle",
    function: "performAuthAction",
    lineno: 1,
  });
  assert.equal(
    clean.debug_meta?.images?.[0]?.debug_id,
    "7b142aa6-973f-48e2-9ba1-ba9675867b6d"
  );
  assert.equal(clean.release, "mobile.synthetic.1");
  assert.equal(event.user?.email, "synthetic@example.test");
});

test("native startup patches fail closed when Expo templates change", () => {
  assert.throws(
    () => injectCrashPrivacy("unrecognized startup", "swift"),
    /Review the native startup/u
  );
  assert.throws(
    () => injectCrashPrivacy("unrecognized startup", "kt"),
    /Review the native startup/u
  );

  const swift = injectCrashPrivacy(
    "func application(_ application: UIApplication, open url: URL) -> Bool { return false }\nfunc application(_ application: UIApplication, didFinishLaunchingWithOptions options: [String: Any]?) -> Bool {\n return true\n}",
    "swift"
  );

  const kotlin = injectCrashPrivacy(
    "fun onCreate() { super.onCreate() }",
    "kt"
  );

  assert.ok(swift.indexOf("options.beforeSend") < swift.indexOf("return true"));
  assert.ok(
    swift.indexOf("options.beforeSend") > swift.indexOf("return false")
  );
  assert.ok(kotlin.includes("hint.clearAttachments()"));
  assert.equal(injectCrashPrivacy(swift, "swift"), swift);
  assert.equal(injectCrashPrivacy(kotlin, "kt"), kotlin);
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

  assert.doesNotMatch(JSON.stringify(clean), new RegExp(token, "u"));
});
