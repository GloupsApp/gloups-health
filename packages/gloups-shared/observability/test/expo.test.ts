import { test } from "bun:test";
import assert from "node:assert/strict";

import withMobileObservability, {
  injectCrashPrivacy,
} from "@gloups/shared/observability/mobile/expo";

const config = { name: "Synthetic", slug: "synthetic" };

test("crash plugin validates public ingestion and private artifact endpoints", () => {
  const options = {
    artifactServer: "http://localhost:3180/",
    dsn: "https://synthetic@api.example.test/api/telemetry/crashes/1",
    release: "mobile.synthetic.1",
  };

  for (const dsn of [
    "http://synthetic@api.example.test/api/telemetry/crashes/1",
    "https://synthetic:password@api.example.test/api/telemetry/crashes/1",
    "https://synthetic@api.example.test/other/1",
    "https://synthetic@api.example.test/api/telemetry/crashes/1?token=secret",
  ]) {
    assert.throws(
      () => withMobileObservability(config, { ...options, dsn }),
      /crash DSN/u
    );
  }

  for (const artifactServer of [
    undefined,
    "http://artifact.example.test/",
    "https://synthetic:password@artifact.example.test/",
    "https://artifact.example.test/?token=secret",
  ]) {
    assert.throws(
      () => withMobileObservability(config, { ...options, artifactServer }),
      /artifact server/u
    );
  }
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
