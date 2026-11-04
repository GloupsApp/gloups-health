import { describe, expect, test } from "bun:test";
import assert from "node:assert/strict";

import type {
  CheckInCommandResult,
  CompanionCommand,
  CompanionDayView,
  CompanionSettings,
} from "@gloups/shared/contracts";
import { AccountApiError } from "@gloups/shared/contracts/client";

import {
  canSaveCheckIn,
  checkInObservedAt,
  createCheckInStore,
} from "../src/check-in-store";
import type { DaySelection } from "../src/day-selection";

type CreateCheckIn = Extract<CompanionCommand, { kind: "create_check_in" }>;

type CheckInClient = Parameters<typeof createCheckInStore>[0]["client"];

type CreationClient = Omit<CheckInClient, "submit"> & {
  submit: (
    command: CreateCheckIn,
    signal?: AbortSignal
  ) => ReturnType<CheckInClient["submit"]>;
};

type CheckInStore = ReturnType<typeof createCheckInStore>;

const selection: DaySelection = {
  date: "2026-11-02",
  timeZone: "Europe/Helsinki",
};

const instant = "2026-11-02T18:19:37.512Z";

const permission = (granted = true, revision = 1): CompanionSettings => ({
  focus: null,
  revision,
  storage: {
    decidedAt: "2026-11-02T17:00:00Z",
    granted,
    purpose: "health_record_storage",
    wordingVersion: "health-storage-v1",
  },
});

const emptyView = (
  selected = selection,
  revision = 0,
  settings = permission()
): CompanionDayView => ({
  day: { date: selected.date, revision, state: "empty" },
  settings,
});

const recordedView = (command: CreateCheckIn): CompanionDayView => ({
  day: {
    checkIn: {
      energy: command.energy,
      mood: command.mood,
      note: command.note,
      observedAt: command.observedAt,
      recordedAt: "2026-11-02T18:20:00Z",
      timeZone: command.timeZone,
      updatedAt: "2026-11-02T18:20:00Z",
    },
    date: command.calendarDate,
    revision: command.expectedDayRevision + 1,
    state: "recorded",
  },
  settings: permission(),
});

const commandResult = (
  command: CreateCheckIn,
  view = recordedView(command)
): CheckInCommandResult => ({
  appliedRevision: command.expectedDayRevision + 1,
  day: view.day,
  requestId: command.requestId,
  settings: view.settings,
});

const harness = (
  overrides: Partial<CreationClient> = {},
  selected = selection
) => {
  let view = emptyView(selected);
  let clock = new Date(instant);
  let identities = 0;
  let authenticationRequests = 0;
  const submitted: CreateCheckIn[] = [];
  const receipts: string[] = [];
  const dates: string[] = [];
  const signals: (AbortSignal | undefined)[] = [];
  const operations: string[] = [];

  const client: CreationClient = {
    day: () => Promise.resolve(view),
    result: () => Promise.reject(new AccountApiError("NOT_FOUND", 404)),
    submit: (command) => {
      view = recordedView(command);

      return Promise.resolve(commandResult(command));
    },
    ...overrides,
  };

  const store = createCheckInStore({
    client: {
      day: (date, signal) => {
        dates.push(date);
        signals.push(signal);
        operations.push("day");

        return client.day(date, signal);
      },
      result: (requestId, signal) => {
        receipts.push(requestId);
        signals.push(signal);
        operations.push("receipt");

        return client.result(requestId, signal);
      },
      submit: (command, signal) => {
        assert.ok(command.kind === "create_check_in");
        submitted.push(command);
        signals.push(signal);
        operations.push("submit");

        return client.submit(command, signal);
      },
    },
    newRequestId: () => {
      identities += 1;

      return `00000000-0000-4000-8000-${String(identities).padStart(12, "0")}`;
    },
    now: () => clock,
    onAuthenticationRequired: () => {
      authenticationRequests += 1;
    },
    selection: selected,
  });

  return {
    authenticationRequests: () => authenticationRequests,
    dates,
    operations,
    receipts,
    setNow: (next: Date) => {
      clock = next;
    },
    setView: (next: CompanionDayView) => {
      view = next;
    },
    signals,
    store,
    submitted,
  };
};

const completeDraft = (store: CheckInStore) => {
  store.beginDraft();
  store.selectRating("energy", 2);
  store.selectRating("mood", 4);
};

describe("account and day scoped check-in", () => {
  test("requires both explicit ratings and confirms the save only after the API", async () => {
    const pending = Promise.withResolvers<CheckInCommandResult>();
    const current = harness({ submit: () => pending.promise });
    await current.store.start();
    current.store.beginDraft();
    const draft = current.store.getSnapshot();
    assert.ok(draft.kind === "draft");
    expect(draft.draft.energy).toBeNull();
    expect(draft.draft.mood).toBeNull();
    expect(checkInObservedAt(draft.draft)).toBe(instant);
    expect(canSaveCheckIn(draft.draft)).toBe(false);
    await current.store.save();
    current.store.selectRating("energy", 2);
    await current.store.save();
    expect(current.submitted).toHaveLength(0);
    current.store.selectRating("mood", 4);
    const saving = current.store.save();
    await current.store.save();
    expect(current.store.getSnapshot().kind).toBe("submitting");
    const [command] = current.submitted;
    assert.ok(command);
    expect(command).toEqual({
      calendarDate: selection.date,
      energy: 2,
      expectedDayRevision: 0,
      expectedSettingsRevision: 1,
      kind: "create_check_in",
      mood: 4,
      observedAt: instant,
      requestId: "00000000-0000-4000-8000-000000000001",
      timeZone: selection.timeZone,
    });
    expect(Object.hasOwn(command, "note")).toBe(false);
    current.setView(recordedView(command));
    pending.resolve(commandResult(command));
    await saving;
    expect(current.submitted).toHaveLength(1);
    expect(current.operations).toEqual(["day", "submit", "day"]);
    expect(current.store.getSnapshot()).toEqual({
      kind: "committed",
      notice: "saved",
      view: recordedView(command),
    });
  });

  test("omits blank notes and enforces the 500-character limit", async () => {
    const current = harness();
    await current.store.start();
    completeDraft(current.store);
    current.store.setNote("x".repeat(501));
    await current.store.save();
    expect(current.submitted).toHaveLength(0);
    current.store.setNote(" \n ");
    await current.store.save();
    const [withoutNote] = current.submitted;

    assert.ok(withoutNote);
    expect(Object.hasOwn(withoutNote, "note")).toBe(false);

    const withNote = harness();
    await withNote.store.start();
    completeDraft(withNote.store);
    withNote.store.setNote("x".repeat(500));
    await withNote.store.save();
    expect(withNote.submitted[0]?.note).toBe("x".repeat(500));
  });

  test("requires an explicit historical time and a choice for repeated times", async () => {
    const selected = {
      date: "2026-11-01",
      timeZone: "America/New_York",
    };

    const current = harness({}, selected);
    await current.store.start();
    completeDraft(current.store);
    await current.store.save();
    expect(current.submitted).toHaveLength(0);
    current.store.setLocalTime("01:30");
    await current.store.save();
    expect(current.submitted).toHaveLength(0);
    current.store.chooseObservation("2026-11-01T01:30:00.000Z");
    await current.store.save();
    expect(current.submitted).toHaveLength(0);
    current.store.chooseObservation("2026-11-01T06:30:00.000Z");
    current.store.setNote("  Synthetic historical note  ");
    await current.store.save();
    expect(current.submitted[0]).toMatchObject({
      calendarDate: selected.date,
      note: "Synthetic historical note",
      observedAt: "2026-11-01T06:30:00.000Z",
      timeZone: selected.timeZone,
    });
  });

  test("rejects nonexistent historical times and resets an earlier offset choice", async () => {
    const current = harness(
      {},
      {
        date: "2026-03-29",
        timeZone: "Europe/Helsinki",
      }
    );

    await current.store.start();
    completeDraft(current.store);
    current.store.setLocalTime("03:30");
    await current.store.save();
    expect(current.submitted).toHaveLength(0);
    current.store.setLocalTime("04:30");
    await current.store.save();
    expect(current.submitted[0]?.observedAt).toBe("2026-03-29T01:30:00.000Z");

    const repeated = harness(
      {},
      {
        date: "2026-11-01",
        timeZone: "America/New_York",
      }
    );

    await repeated.store.start();
    completeDraft(repeated.store);
    repeated.store.setLocalTime("01:30");
    repeated.store.chooseObservation("2026-11-01T05:30:00.000Z");
    repeated.store.setLocalTime("01:45");
    await repeated.store.save();
    expect(repeated.submitted).toHaveLength(0);
  });

  test("never creates a future day and uses the pinned timezone for Today", async () => {
    const future = harness({}, { ...selection, date: "2026-11-03" });
    await future.store.start();
    completeDraft(future.store);
    await future.store.save();
    expect(future.store.getSnapshot().kind).toBe("ready");
    expect(future.submitted).toHaveLength(0);

    const current = harness({}, { ...selection, date: "2026-11-03" });
    current.setNow(new Date("2026-11-02T22:30:00Z"));
    await current.store.start();
    completeDraft(current.store);
    await current.store.save();
    expect(current.submitted[0]?.observedAt).toBe("2026-11-02T22:30:00.000Z");
    expect(current.submitted[0]?.calendarDate).toBe("2026-11-03");
  });

  test("blocks creation without current storage permission or over a record", async () => {
    await Promise.all(
      [permission(false), { ...permission(), storage: null }].map(
        async (settings) => {
          const denied = harness({
            day: () => Promise.resolve(emptyView(selection, 0, settings)),
          });

          await denied.store.start();
          completeDraft(denied.store);
          await denied.store.save();
          expect(denied.store.getSnapshot().kind).toBe("ready");
          expect(denied.submitted).toHaveLength(0);
        }
      )
    );

    const current = harness();
    await current.store.start();
    completeDraft(current.store);
    await current.store.save();
    current.store.beginDraft();
    await current.store.save();
    expect(current.submitted).toHaveLength(1);
  });

  test("checks the receipt before exact replay after an unknown outcome", async () => {
    let attempts = 0;

    const current = harness({
      submit: (command) => {
        attempts += 1;

        if (attempts === 1) {
          return Promise.reject(new TypeError("Synthetic lost response"));
        }

        current.setView(recordedView(command));

        return Promise.resolve(commandResult(command));
      },
    });

    await current.store.start();
    completeDraft(current.store);
    await current.store.save();
    expect(current.store.getSnapshot().kind).toBe("uncertain");
    current.store.beginDraft();
    current.store.selectRating("energy", 5);
    current.store.setNote("Discarded while uncertain");
    await current.store.reload();
    await current.store.save();
    expect(current.submitted).toHaveLength(1);
    await current.store.retry();
    expect(current.submitted).toHaveLength(2);
    expect(current.submitted[1]).toBe(current.submitted[0]);
    const [submittedCommand] = current.submitted;

    assert.ok(submittedCommand);
    expect(current.receipts).toEqual([submittedCommand.requestId]);
    expect(current.operations).toEqual([
      "day",
      "submit",
      "receipt",
      "submit",
      "day",
    ]);
    expect(current.store.getSnapshot().kind).toBe("committed");
  });

  test("uses a found receipt without replay and shows the current withdrawn policy", async () => {
    const receipt = Promise.withResolvers<CheckInCommandResult>();

    const restricted: CompanionDayView = {
      day: {
        date: selection.date,
        retained: true,
        revision: 1,
        state: "restricted",
      },
      settings: permission(false, 3),
    };

    const current = harness({
      result: () => receipt.promise,
      submit: () => Promise.reject(new TypeError("Synthetic lost response")),
    });

    await current.store.start();
    completeDraft(current.store);
    current.store.setNote("Synthetic content hidden after withdrawal");
    await current.store.save();
    const checking = current.store.retry();
    await current.store.retry();
    expect(current.receipts).toHaveLength(1);
    const [command] = current.submitted;
    assert.ok(command);
    current.setView(restricted);
    receipt.resolve(commandResult(command));
    await checking;
    expect(current.submitted).toHaveLength(1);
    expect(current.store.getSnapshot()).toEqual({
      kind: "committed",
      notice: "reconciled",
      view: restricted,
    });
    expect(JSON.stringify(current.store.getSnapshot())).not.toContain(
      command.note
    );
  });

  test("does not replay while the receipt is unavailable or invalid", async () => {
    await Promise.all(
      [429, 500].map(async (status) => {
        const current = harness({
          result: () =>
            Promise.reject(new AccountApiError("RATE_LIMITED", status)),
          submit: () =>
            Promise.reject(new TypeError("Synthetic lost response")),
        });

        await current.store.start();
        completeDraft(current.store);
        await current.store.save();
        await current.store.retry();
        expect(current.submitted).toHaveLength(1);
        expect(current.store.getSnapshot().kind).toBe("uncertain");
      })
    );

    const invalid = harness({
      result: () =>
        Promise.resolve({
          appliedRevision: 1,
          requestId: "00000000-0000-4000-8000-000000000099",
          settings: permission(),
        }),
      submit: () => Promise.reject(new TypeError("Synthetic lost response")),
    });

    await invalid.store.start();
    completeDraft(invalid.store);
    await invalid.store.save();
    await invalid.store.retry();
    expect(invalid.submitted).toHaveLength(1);
    expect(invalid.store.getSnapshot().kind).toBe("uncertain");
  });

  test("does not restore an old record when a found receipt now points to an empty day", async () => {
    const current = harness({
      result: () => {
        const [command] = current.submitted;

        assert.ok(command);

        return Promise.resolve(commandResult(command));
      },
      submit: () => Promise.reject(new TypeError("Synthetic lost response")),
    });

    await current.store.start();
    completeDraft(current.store);
    current.store.setNote("Synthetic removed record");
    await current.store.save();
    const latest = emptyView(selection, 4);

    current.setView(latest);
    await current.store.retry();
    expect(current.submitted).toHaveLength(1);
    expect(current.store.getSnapshot()).toEqual({
      kind: "committed",
      notice: "reconciled",
      view: latest,
    });
    expect(JSON.stringify(current.store.getSnapshot())).not.toContain(
      "Synthetic removed record"
    );
  });

  test("retries only the day read once commitment is known", async () => {
    let reads = 0;

    const current = harness({
      day: () => {
        reads += 1;

        if (reads === 2) {
          return Promise.reject(new TypeError("Synthetic refresh unavailable"));
        }

        const [command] = current.submitted;

        return Promise.resolve(command ? recordedView(command) : emptyView());
      },
    });

    await current.store.start();
    completeDraft(current.store);
    await current.store.save();
    expect(current.store.getSnapshot()).toMatchObject({
      kind: "uncertain",
      outcome: "committed",
    });
    await current.store.retry();
    expect(current.submitted).toHaveLength(1);
    expect(current.receipts).toHaveLength(0);
    expect(current.operations).toEqual(["day", "submit", "day", "day"]);
    expect(current.store.getSnapshot().kind).toBe("committed");
  });

  test("requires a fresh view after a revision conflict", async () => {
    let attempts = 0;

    const current = harness({
      submit: (command) => {
        attempts += 1;

        if (attempts === 1) {
          return Promise.reject(new AccountApiError("REVISION_CONFLICT", 409));
        }

        current.setView(recordedView(command));

        return Promise.resolve(commandResult(command));
      },
    });

    await current.store.start();
    completeDraft(current.store);
    await current.store.save();
    expect(current.store.getSnapshot()).toEqual({
      kind: "conflict",
      reason: "changed",
    });
    completeDraft(current.store);
    await current.store.save();
    await current.store.retry();
    expect(current.submitted).toHaveLength(1);
    current.setView(emptyView(selection, 8, permission(true, 7)));
    await current.store.reload();
    completeDraft(current.store);
    await current.store.save();
    expect(current.submitted[1]).toMatchObject({
      expectedDayRevision: 8,
      expectedSettingsRevision: 7,
    });
    expect(current.submitted[1]?.requestId).not.toBe(
      current.submitted[0]?.requestId
    );
  });

  test("treats storage rejection as current policy rather than an account failure", async () => {
    const current = harness({
      submit: () =>
        Promise.reject(new AccountApiError("STORAGE_REQUIRED", 403)),
    });

    await current.store.start();
    completeDraft(current.store);
    await current.store.save();
    expect(current.authenticationRequests()).toBe(0);
    expect(current.store.getSnapshot()).toEqual({
      kind: "conflict",
      reason: "storage",
    });
    current.setView(emptyView(selection, 0, permission(false, 2)));
    await current.store.reload();
    completeDraft(current.store);
    await current.store.save();
    expect(current.submitted).toHaveLength(1);
  });

  test("clears health values whenever the current permission is absent", async () => {
    const current = harness();
    await current.store.start();
    completeDraft(current.store);
    current.store.setNote("Synthetic health content");
    await current.store.save();
    const [command] = current.submitted;
    assert.ok(command);
    current.setView({
      ...recordedView(command),
      settings: permission(false, 2),
    });
    await current.store.reload();
    expect(current.store.getSnapshot()).toEqual({
      kind: "ready",
      view: {
        day: {
          date: selection.date,
          retained: true,
          revision: 1,
          state: "restricted",
        },
        settings: permission(false, 2),
      },
    });
    expect(JSON.stringify(current.store.getSnapshot())).not.toContain(
      command.note
    );
  });

  test("retires a delayed read before a new context can load", async () => {
    const pending = Promise.withResolvers<CompanionDayView>();
    let reads = 0;

    const current = harness({
      day: () => {
        reads += 1;

        return reads === 1 ? pending.promise : Promise.resolve(emptyView());
      },
    });

    const loading = current.store.start();
    current.store.retire();
    await current.store.start();
    pending.reject(new AccountApiError("EMAIL_UNVERIFIED", 403));
    await loading;
    expect(current.signals[0]?.aborted).toBe(true);
    expect(current.authenticationRequests()).toBe(0);
    expect(current.store.getSnapshot()).toEqual({
      kind: "ready",
      view: emptyView(),
    });
  });

  test("retires a delayed save and drops its draft before another account", async () => {
    const pending = Promise.withResolvers<CheckInCommandResult>();
    const current = harness({ submit: () => pending.promise });
    await current.store.start();
    completeDraft(current.store);
    current.store.setNote("Synthetic first account content");
    const saving = current.store.save();
    const [command] = current.submitted;
    assert.ok(command);
    current.store.retire();
    pending.resolve(commandResult(command));
    await saving;
    expect(current.signals[1]?.aborted).toBe(true);
    expect(current.store.getSnapshot()).toEqual({ kind: "loading" });
    expect(current.dates).toHaveLength(1);
    const nextAccount = harness();
    await nextAccount.store.start();
    expect(nextAccount.store.getSnapshot()).toEqual({
      kind: "ready",
      view: emptyView(),
    });
    await current.store.retry();
    expect(current.submitted).toHaveLength(1);
  });

  test("retires receipt reconciliation without a replay or policy read", async () => {
    const pending = Promise.withResolvers<CheckInCommandResult>();

    const current = harness({
      result: () => pending.promise,
      submit: () => Promise.reject(new TypeError("Synthetic lost response")),
    });

    await current.store.start();
    completeDraft(current.store);
    await current.store.save();
    const checking = current.store.retry();
    const [command] = current.submitted;
    assert.ok(command);
    current.store.retire();
    pending.resolve(commandResult(command));
    await checking;
    expect(current.signals[2]?.aborted).toBe(true);
    expect(current.dates).toHaveLength(1);
    expect(current.submitted).toHaveLength(1);
    expect(current.store.getSnapshot()).toEqual({ kind: "loading" });
  });

  test("retires a confirmed refresh before it can restore cached health", async () => {
    const pending = Promise.withResolvers<CompanionDayView>();
    let reads = 0;

    const current = harness({
      day: () => {
        reads += 1;

        return reads === 1 ? Promise.resolve(emptyView()) : pending.promise;
      },
    });

    await current.store.start();
    completeDraft(current.store);
    const saving = current.store.save();
    await Promise.resolve();
    const [command] = current.submitted;
    assert.ok(command);
    current.store.retire();
    pending.resolve(recordedView(command));
    await saving;
    expect(current.store.getSnapshot()).toEqual({ kind: "loading" });
  });

  test("returns only admitted authentication failures to the sole account gate", async () => {
    await Promise.all(
      [
        new AccountApiError("AUTH_REQUIRED", 401),
        new AccountApiError("EMAIL_UNVERIFIED", 403),
      ].map(async (apiError) => {
        const current = harness({ day: () => Promise.reject(apiError) });

        await current.store.start();
        expect(current.authenticationRequests()).toBe(1);
        expect(current.store.getSnapshot()).toEqual({ kind: "loading" });
      })
    );

    const unavailable = harness({
      day: () => Promise.reject(new AccountApiError("STORAGE_REQUIRED", 403)),
    });

    await unavailable.store.start();
    expect(unavailable.authenticationRequests()).toBe(0);
    expect(unavailable.store.getSnapshot()).toEqual({ kind: "unavailable" });
  });
});
