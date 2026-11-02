import assert from "node:assert/strict";
import { test } from "node:test";

import { androidButtonOrdinal } from "./native-buttons.ts";

const captured = [
  "#root screen",
  '          #before button "Another control"',
  '          #label group "Create an account"',
  '          #text text "Create an account"',
  "          #control button",
].join("\n");

test("a current native label selects its role-only sibling after other buttons", () => {
  assert.equal(androidButtonOrdinal(captured, "Create an account"), 1);
});

test("a control or visible label outside the semantic group's parent is rejected", () => {
  assert.throws(() =>
    androidButtonOrdinal(
      captured.replace("          #control button", " #control button"),
      "Create an account"
    )
  );
  assert.throws(() =>
    androidButtonOrdinal(
      captured.replace("          #text text", " #text text"),
      "Create an account"
    )
  );
});

test("missing, duplicate, or mismatched label bindings are rejected", () => {
  assert.throws(() => androidButtonOrdinal(captured, "Missing"));
  assert.throws(() =>
    androidButtonOrdinal(`${captured}\n${captured}`, "Create an account")
  );
  assert.throws(() =>
    androidButtonOrdinal(
      captured.replace('#text text "Create an account"', '#text text "Other"'),
      "Create an account"
    )
  );
});

test("a reused global expression keeps its caller's state and finds the same binding", () => {
  const name = /Create an account/gu;
  name.lastIndex = 5;

  assert.equal(androidButtonOrdinal(captured, name), 1);
  assert.equal(androidButtonOrdinal(captured, name), 1);
  assert.equal(name.lastIndex, 5);
});
