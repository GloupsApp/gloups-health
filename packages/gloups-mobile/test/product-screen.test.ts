import { test } from "bun:test";
import assert from "node:assert/strict";

import { productScreenForSegments } from "../src/product-screen";

test("screen labels retain route meaning without callback values", () => {
  assert.equal(productScreenForSegments([]), "account");
  assert.equal(productScreenForSegments(["index"]), "account");
  assert.equal(
    productScreenForSegments(["(companion)", "(tabs)", "today"]),
    "account"
  );
  assert.equal(
    productScreenForSegments(["(companion)", "(tabs)", "settings"]),
    "account"
  );
  assert.equal(productScreenForSegments(["(companion)", "account"]), "account");
  assert.equal(productScreenForSegments(["verified"]), "verified");
  assert.equal(productScreenForSegments(["reset-password"]), "reset-password");
  assert.equal(
    productScreenForSegments(["auth-complete", "synthetic-private-attempt"]),
    "auth-complete"
  );
});

test("unknown paths and unexpected nested routes produce no screen event", () => {
  for (const segments of [
    ["synthetic-private-route"],
    ["2026-11-02"],
    ["health-note-synthetic"],
    ["synthetic-account-id"],
    ["companion-example"],
    ["(companion)", "account", "synthetic-private-value"],
    ["(companion)", "(tabs)", "synthetic-private-value"],
    ["auth-complete"],
    ["verified", "synthetic-private-value"],
    ["reset-password", "synthetic-private-token"],
    ["index", "synthetic-private-value"],
    ["auth-complete", "synthetic-private-attempt", "unexpected"],
  ]) {
    assert.equal(productScreenForSegments(segments), undefined);
  }
});
