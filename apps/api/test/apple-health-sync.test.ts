import assert from "node:assert/strict";
import { test } from "node:test";

import {
  advanceHealthCursor,
  changeHealthConnection,
} from "@companion/domain/apple-health-sync";
import type { CursorChange } from "@companion/domain/apple-health-sync";

const since = "2026-10-30T00:00:00Z";
const importedAt = "2026-11-01T00:00:00Z";

const initial = changeHealthConnection(
  null,
  { deviceId: "test-phone", expectedGeneration: null, kind: "connect" },
  "generation-1",
  since
);

const batch: CursorChange = {
  anchor: "after-sleep",
  deviceId: "test-phone",
  expectedRevision: 0,
  generation: "generation-1",
  replaceSince: null,
  stream: "sleep",
};

test("cursor advancement is isolated per source stream and rejects a replay", () => {
  const sleep = advanceHealthCursor(initial, batch, importedAt, true);

  const both = advanceHealthCursor(
    sleep,
    { ...batch, anchor: "after-steps", stream: "steps" },
    importedAt,
    true
  );

  assert.deepEqual(both.cursors, [
    {
      anchor: "after-sleep",
      importedAt,
      readable: true,
      revision: 1,
      since,
      stream: "sleep",
    },
    {
      anchor: "after-steps",
      importedAt,
      readable: true,
      revision: 1,
      since,
      stream: "steps",
    },
  ]);
  assert.throws(() => advanceHealthCursor(both, batch, importedAt, true), {
    code: "REVISION_CONFLICT",
  });
});

test("pausing preserves the last cursor and resuming retires in-flight work", () => {
  const active = advanceHealthCursor(initial, batch, importedAt, true);

  const paused = changeHealthConnection(
    active,
    { expectedGeneration: active.generation, kind: "pause" },
    "generation-2",
    since
  );

  const resumed = changeHealthConnection(
    paused,
    {
      deviceId: "test-phone",
      expectedGeneration: paused.generation,
      kind: "connect",
    },
    "generation-3",
    since
  );

  assert.equal(resumed.phase, "active");
  assert.deepEqual(resumed.cursors, active.cursors);
  assert.throws(
    () =>
      advanceHealthCursor(
        resumed,
        { ...batch, expectedRevision: 1 },
        importedAt,
        true
      ),
    { code: "REVISION_CONFLICT" }
  );
});

test("removal blocks the old generation even after explicit reconnection", () => {
  const removed = changeHealthConnection(
    initial,
    { expectedGeneration: initial.generation, kind: "remove" },
    "generation-2",
    since
  );

  const replacement = changeHealthConnection(
    removed,
    {
      deviceId: "test-phone",
      expectedGeneration: removed.generation,
      kind: "connect",
    },
    "generation-3",
    since
  );

  assert.equal(replacement.phase, "active");
  assert.deepEqual(replacement.cursors, []);
  assert.throws(
    () => advanceHealthCursor(replacement, batch, importedAt, true),
    {
      code: "REVISION_CONFLICT",
    }
  );
});
