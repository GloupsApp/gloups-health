import { test } from "bun:test";
import assert from "node:assert/strict";

import {
  decodeHealthDelta,
  decodeHealthReplacement,
} from "@mobile/apple-health-pages";
import type { AppleHealthNativePage } from "@mobile/apple-health-pages";

const sample = {
  endsAt: "2026-11-01T07:01:00Z",
  id: "00000000-0000-4000-8000-000000000001",
  kind: "steps",
  recordedAt: null,
  source: { id: "test.watch", name: "Synthetic watch", productType: null },
  startsAt: "2026-11-01T07:00:00Z",
  timeZone: "Etc/UTC",
  unit: "count",
  value: 12,
};

const page = {
  added: [sample],
  anchor: "valid-anchor",
  hasMore: false,
  removed: ["00000000-0000-4000-8000-000000000002"],
  state: "changes",
} satisfies AppleHealthNativePage;

test("a delta retains pagination and deletions for the requested stream", () => {
  assert.deepEqual(decodeHealthDelta("steps", { ...page, hasMore: true }), {
    ...page,
    hasMore: true,
    state: "delta",
    stream: "steps",
  });
  assert.deepEqual(decodeHealthDelta("steps", { state: "expired" }), {
    state: "expired",
  });
  assert.throws(() => decodeHealthDelta("exercise", page));
  assert.throws(() => decodeHealthDelta("steps", { ...page, anchor: "" }));
});

test("a replacement requires a complete matching snapshot and carries no tombstones", () => {
  assert.deepEqual(decodeHealthReplacement("steps", page), {
    added: [sample],
    anchor: page.anchor,
    state: "replacement",
    stream: "steps",
  });
  assert.throws(() =>
    decodeHealthReplacement("steps", { ...page, hasMore: true })
  );
  assert.throws(() => decodeHealthReplacement("steps", { ...page, added: [] }));
  assert.throws(() => decodeHealthReplacement("exercise", page));
});
