import { test } from "bun:test";
import assert from "node:assert/strict";

import type { AppleHealthStatusView } from "@gloups/shared/contracts";
import { appleHealthFreshnessMessage } from "@mobile/apple-health-freshness";

test("an empty cursor update cannot make the last record import look current", () => {
  const lastImportedAt = "2026-11-01T06:00:00Z";
  const now = "2026-11-03T06:00:00Z";

  const status = {
    connection: {
      cursors: [
        {
          anchor: "last-sleep",
          importedAt: lastImportedAt,
          readable: true,
          revision: 1,
          since: lastImportedAt,
          stream: "sleep",
        },
        {
          anchor: "empty-steps",
          importedAt: now,
          readable: false,
          revision: 1,
          since: lastImportedAt,
          stream: "steps",
        },
      ],
      deviceId: "00000000-0000-4000-8000-000000000001",
      generation: "00000000-0000-4000-8000-000000000002",
      phase: "active",
      since: lastImportedAt,
    },
    lastImportedAt,
    settingsRevision: 1,
    state: "available",
    storageGranted: true,
  } satisfies AppleHealthStatusView;

  assert.equal(
    appleHealthFreshnessMessage(status, Date.parse(now)),
    "Last import was over a day ago."
  );
  assert.equal(
    appleHealthFreshnessMessage(
      { ...status, lastImportedAt: null },
      Date.parse(now)
    ),
    "Connected. No confirmed import time is available."
  );
});
