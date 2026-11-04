import assert from "node:assert/strict";
import { test } from "node:test";

import { CheckInObservationTime } from "@companion/domain/check-in-observation-time";
import { initialSettings, visibleDay } from "@companion/domain/companion";
import type {
  CreateCheckIn,
  EditCheckIn,
  RemoveCheckIn,
  SettingsChange,
  StoredDay,
} from "@companion/domain/companion";
import {
  changeSettings,
  recordCheckIn,
  removeCheckIn,
  requireDayChangePermission,
} from "@companion/domain/companion-transitions";

const date = "2026-10-30";
const recordedAt = new Date("2026-10-30T18:30:00.000Z");
const editedAt = new Date("2026-10-30T19:30:00.000Z");

const observationTime = CheckInObservationTime.create({
  calendarDate: date,
  observedAt: new Date("2026-10-30T20:15:00+02:00"),
  timeZone: "Europe/Helsinki",
});

assert.ok(observationTime);

const create: CreateCheckIn = {
  energy: 2,
  expectedDayRevision: 0,
  expectedSettingsRevision: 1,
  kind: "create_check_in",
  mood: 4,
  note: "Synthetic note",
  observationTime,
};

const remove: RemoveCheckIn = {
  expectedDayRevision: 2,
  kind: "delete_check_in",
};

test("an observation belongs to its local check-in date across midnight", () => {
  const observedAt = new Date("2026-10-30T23:30:00Z");
  const timeZone = "Europe/Helsinki";
  const nextDate = "2026-10-31";

  const observation = CheckInObservationTime.create({
    calendarDate: nextDate,
    observedAt,
    timeZone,
  });

  assert.ok(observation);
  assert.equal(observation.calendarDate, nextDate);
  assert.equal(observation.observedAt, "2026-10-30T23:30:00.000Z");
  assert.equal(observation.timeZone, timeZone);
  assert.equal(
    CheckInObservationTime.create({ calendarDate: date, observedAt, timeZone }),
    null
  );
  assert.throws(
    () =>
      recordCheckIn(
        { date, kind: "unseen", revision: 0 },
        { ...create, observationTime: observation },
        recordedAt
      ),
    { code: "REVISION_CONFLICT" }
  );
});

test("editing preserves the observation and removal preserves the day revision", () => {
  const unseen: StoredDay = { date, kind: "unseen", revision: 0 };
  const recorded = recordCheckIn(unseen, create, recordedAt);

  const edit: EditCheckIn = {
    energy: 5,
    expectedDayRevision: 1,
    expectedSettingsRevision: 1,
    kind: "edit_check_in",
    mood: 3,
  };

  const edited = recordCheckIn(recorded, edit, editedAt);
  assert.deepEqual(edited.checkIn, {
    energy: 5,
    mood: 3,
    observationTime,
    recordedAt: "2026-10-30T18:30:00.000Z",
    updatedAt: "2026-10-30T19:30:00.000Z",
  });
  assert.equal(
    edited.checkIn.observationTime.observedAt,
    "2026-10-30T18:15:00.000Z"
  );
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
  const grant: SettingsChange = {
    expectedSettingsRevision: 0,
    focus: null,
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
