import assert from "node:assert/strict";
import { test } from "node:test";

import { readConfig } from "@api/config";

const environment = {
  API_URL: "https://api.example.test",
  AUTH_SECRET: "synthetic-authentication-secret-for-testing",
  DATABASE_URL: "postgresql://synthetic:synthetic@localhost/synthetic",
  EMAIL_DELIVERY_TOKEN: "synthetic-delivery-token-for-testing",
  EMAIL_DELIVERY_URL: "https://delivery.example.test/messages",
  NODE_ENV: "production",
};

test("PostHog is optional and blank deployment settings disable export", () => {
  for (const extra of [{}, { POSTHOG_HOST: "", POSTHOG_PROJECT_TOKEN: "" }]) {
    const config = readConfig({ ...environment, ...extra });
    assert.equal(config.POSTHOG_HOST, undefined);
    assert.equal(config.POSTHOG_PROJECT_TOKEN, undefined);
  }
});

test("PostHog requires a complete configuration pair", () => {
  for (const extra of [
    { POSTHOG_HOST: "https://ingest.example.test" },
    { POSTHOG_PROJECT_TOKEN: "synthetic-project-token" },
  ]) {
    assert.throws(
      () => readConfig({ ...environment, ...extra }),
      /PostHog requires both/u
    );
  }
});

test("PostHog configuration rejects unsafe ingestion origins without echoing tokens", () => {
  for (const host of [
    "http://ingest.example.test",
    "http://127.0.0.1:9999",
    "https://synthetic:private@ingest.example.test",
    "https://ingest.example.test/path",
    "https://ingest.example.test/?token=private",
    "https://ingest.example.test/#private",
    "file:///private",
    "invalid",
  ]) {
    assert.throws(() =>
      readConfig({
        ...environment,
        POSTHOG_HOST: host,
        POSTHOG_PROJECT_TOKEN: "synthetic-private-project-token",
      })
    );
  }
});

test("PostHog permits HTTPS and local HTTP collectors only outside production", () => {
  const config = readConfig({
    ...environment,
    POSTHOG_HOST: "https://ingest.example.test",
    POSTHOG_PROJECT_TOKEN: "synthetic-project-token",
  });

  assert.equal(config.POSTHOG_HOST, "https://ingest.example.test");
  assert.equal(
    readConfig({
      ...environment,
      NODE_ENV: "test",
      POSTHOG_HOST: "http://127.0.0.1:9999",
      POSTHOG_PROJECT_TOKEN: "synthetic-project-token",
    }).POSTHOG_HOST,
    "http://127.0.0.1:9999"
  );
});
