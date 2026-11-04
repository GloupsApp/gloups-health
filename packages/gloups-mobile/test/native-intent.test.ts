import { test } from "bun:test";
import assert from "node:assert/strict";

import { redirectSystemPath } from "../src/native-intent";

test("warm provider completions stay on the screen awaiting WebBrowser", () => {
  for (const query of ["error=access_denied", "cookie=synthetic-session", ""]) {
    const path = `gloups-health://auth-complete/synthetic-attempt?${query}`;

    assert.equal(redirectSystemPath({ initial: false, path }), null);
  }
});

test("cold provider callbacks retain their existing route", () => {
  const path =
    "gloups-health://auth-complete/synthetic-attempt?error=access_denied";

  assert.equal(redirectSystemPath({ initial: true, path }), path);
});

test("verification, reset, foreign and malformed links retain their existing routing", () => {
  for (const path of [
    "gloups-health://verified?error=INVALID_TOKEN",
    "gloups-health://reset-password?token=synthetic",
    "gloups-health://auth-complete/",
    "gloups-health://auth-complete/attempt/extra",
    "other-app://auth-complete/synthetic-attempt",
    "https://example.test/auth-complete/synthetic-attempt",
    "/reset-password?error=INVALID_TOKEN",
    "not a URL",
  ]) {
    for (const initial of [false, true]) {
      assert.equal(redirectSystemPath({ initial, path }), path);
    }
  }
});
