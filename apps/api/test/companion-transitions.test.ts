import assert from "node:assert/strict";
import { test } from "node:test";

import { initialSettings, visibleDay } from "@companion/companion";
import type {
  CreateCheckInCommand,
  DeleteCheckInCommand,
  EditCheckInCommand,
  SettingsCommand,
  StoredDay,
} from "@companion/companion";
import {
  changeSettings,
  recordCheckIn,
  removeCheckIn,
  requireDayChangePermission,
} from "@companion/companion-transitions";

const date = "2026-10-30";
const recordedAt = new Date("2026-10-30T18:30:00.000Z");
const editedAt = new Date("2026-10-30T19:30:00.000Z");

const create: CreateCheckInCommand = {
  calendarDate: date,
  energy: 2,
  expectedDayRevision: 0,
  expectedSettingsRevision: 1,
  kind: "create_check_in",
  mood: 4,
  note: "Synthetic note",
  observedAt: "2026-10-30T20:15:00+02:00",
  requestId: "create",
  timeZone: "Europe/Helsinki",
};

const remove: DeleteCheckInCommand = {
  calendarDate: date,
  expectedDayRevision: 2,
  kind: "delete_check_in",
  requestId: "remove",
};

test("editing preserves the observation and removal preserves the day revision", () => {
  const unseen: StoredDay = { date, kind: "unseen", revision: 0 };
  const recorded = recordCheckIn(unseen, create, recordedAt);

  const edit: EditCheckInCommand = {
    calendarDate: date,
    energy: 5,
    expectedDayRevision: 1,
    expectedSettingsRevision: 1,
    kind: "edit_check_in",
    mood: 3,
    requestId: "edit",
  };

  const edited = recordCheckIn(recorded, edit, editedAt);
  assert.deepEqual(edited.checkIn, {
    energy: 5,
    mood: 3,
    observedAt: "2026-10-30T18:15:00.000Z",
    recordedAt: "2026-10-30T18:30:00.000Z",
    timeZone: "Europe/Helsinki",
    updatedAt: "2026-10-30T19:30:00.000Z",
  });
  assert.equal(edited.revision, 2);

  const removed = removeCheckIn(edited, remove);
  assert.deepEqual(removed, { date, kind: "removed", revision: 3 });
  assert.deepEqual(
    removeCheckIn(removed, { ...remove, expectedDayRevision: 3 }),
    removed
  );

  const recreated = recordCheckIn(
    removed,
    { ...create, expectedDayRevision: 3 },
    editedAt
  );

  assert.equal(recreated.revision, 4);
  assert.throws(() => removeCheckIn(recreated, remove), {
    code: "REVISION_CONFLICT",
  });
});

test("a withdrawal invalidates stale writes, hides a retained day and permits removal", () => {
  const grant: SettingsCommand = {
    expectedSettingsRevision: 0,
    focus: null,
    kind: "settings",
    requestId: "grant",
    storage: { granted: true, wordingVersion: "health-storage-v1" },
  };

  const granted = changeSettings(initialSettings, grant, recordedAt);

  const recorded = recordCheckIn(
    { date, kind: "unseen", revision: 0 },
    create,
    recordedAt
  );

  const declined = changeSettings(
    granted,
    {
      ...grant,
      expectedSettingsRevision: 1,
      requestId: "withdraw",
      storage: { ...grant.storage, granted: false },
    },
    editedAt
  );

  assert.equal(declined.revision, 2);
  assert.throws(() => requireDayChangePermission(declined, create), {
    code: "REVISION_CONFLICT",
  });
  assert.throws(
    () =>
      requireDayChangePermission(declined, {
        ...create,
        expectedSettingsRevision: 2,
      }),
    { code: "STORAGE_REQUIRED" }
  );
  requireDayChangePermission(declined, remove);
  assert.deepEqual(visibleDay(declined, recorded), {
    date,
    retained: true,
    revision: 1,
    state: "restricted",
  });
});
