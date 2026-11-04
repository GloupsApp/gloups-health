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
  canEditCheckIn,
  canRemoveCheckIn,
  createCheckInStore,
} from "../src/check-in-store";
import type { DaySelection } from "../src/day-selection";

type Mutation = Exclude<CompanionCommand, { kind: "settings" }>;

type CheckInClient = Parameters<typeof createCheckInStore>[0]["client"];

type CheckInStore = ReturnType<typeof createCheckInStore>;

type LifecycleKind = "edit_check_in" | "delete_check_in";

const lifecycleKinds: LifecycleKind[] = ["edit_check_in", "delete_check_in"];

const selection: DaySelection = {
  date: "2026-11-01",
  timeZone: "Europe/Helsinki",
};

const permission = (granted = true, revision = 7): CompanionSettings => ({
  focus: null,
  revision,
  storage: {
    decidedAt: "2026-11-01T09:00:00Z",
    granted,
    purpose: "health_record_storage",
    wordingVersion: "health-storage-v1",
  },
});

const recordedView = (revision = 3): CompanionDayView => ({
  day: {
    checkIn: {
      energy: 2,
      mood: 4,
      note: "Synthetic original note",
      observedAt: "2026-11-01T06:30:00Z",
      recordedAt: "2026-11-02T08:00:00Z",
      timeZone: "America/New_York",
      updatedAt: "2026-11-02T08:00:00Z",
    },
    date: selection.date,
    revision,
    state: "recorded",
  },
  settings: permission(),
});

const emptyView = (revision: number): CompanionDayView => ({
  day: { date: selection.date, revision, state: "empty" },
  settings: permission(),
});

const restrictedView = (retained = true, revision = 3): CompanionDayView => ({
  day: { date: selection.date, retained, revision, state: "restricted" },
  settings: permission(false, 8),
});

const resultFor = (
  command: Mutation,
  view: CompanionDayView,
  appliedRevision = command.expectedDayRevision + 1
): CheckInCommandResult => ({
  appliedRevision,
  day: view.day,
  requestId: command.requestId,
  settings: view.settings,
});

const appliedView = (
  command: Mutation,
  view: CompanionDayView
): CompanionDayView => {
  switch (command.kind) {
    case "create_check_in": {
      return {
        day: {
          checkIn: {
            energy: command.energy,
            mood: command.mood,
            note: command.note,
            observedAt: command.observedAt,
            recordedAt: "2026-11-02T10:00:00Z",
            timeZone: command.timeZone,
            updatedAt: "2026-11-02T10:00:00Z",
          },
          date: command.calendarDate,
          revision: command.expectedDayRevision + 1,
          state: "recorded",
        },
        settings: view.settings,
      };
    }

    case "edit_check_in": {
      assert.ok(view.day.state === "recorded");

      return {
        day: {
          ...view.day,
          checkIn: {
            ...view.day.checkIn,
            energy: command.energy,
            mood: command.mood,
            note: command.note,
            updatedAt: "2026-11-02T10:00:00Z",
          },
          revision: command.expectedDayRevision + 1,
        },
        settings: view.settings,
      };
    }

    case "delete_check_in": {
      const revision = command.expectedDayRevision + 1;

      return view.settings.storage?.granted === true
        ? emptyView(revision)
        : restrictedView(false, revision);
    }

    default: {
      const exhaustive: never = command;

      return exhaustive;
    }
  }
};

const harness = (
  overrides: Partial<CheckInClient> = {},
  initial = recordedView()
) => {
  let view = initial;
  let identities = 0;
  const submitted: Mutation[] = [];
  const operations: string[] = [];
  const signals: (AbortSignal | undefined)[] = [];

  const client: CheckInClient = {
    day: () => Promise.resolve(view),
    result: () => Promise.reject(new AccountApiError("NOT_FOUND", 404)),
    submit: (command) => {
      view = appliedView(command, view);

      return Promise.resolve(resultFor(command, view));
    },
    ...overrides,
  };

  const store = createCheckInStore({
    client: {
      day: (date, signal) => {
        operations.push("day");
        signals.push(signal);

        return client.day(date, signal);
      },
      result: (requestId, signal) => {
        operations.push("receipt");
        signals.push(signal);

        return client.result(requestId, signal);
      },
      submit: (command, signal) => {
        submitted.push(command);
        operations.push("submit");
        signals.push(signal);

        return client.submit(command, signal);
      },
    },
    newRequestId: () => {
      identities += 1;

      return `00000000-0000-4000-8000-${String(identities).padStart(12, "0")}`;
    },
    now: () => new Date("2026-11-02T10:00:00Z"),
    onAuthenticationRequired: () => {
      throw new Error(
        "Unexpected authentication request in lifecycle fixture."
      );
    },
    selection,
  });

  return {
    operations,
    setView: (next: CompanionDayView) => {
      view = next;
    },
    signals,
    store,
    submitted,
  };
};

const submitChange = (store: CheckInStore, kind: LifecycleKind) => {
  switch (kind) {
    case "edit_check_in": {
      store.beginEdit();
      store.selectRating("energy", 5);
      store.setNote("Synthetic edited note");

      return store.saveChanges();
    }

    case "delete_check_in": {
      store.beginRemoval();

      return store.confirmRemoval();
    }

    default: {
      const exhaustive: never = kind;

      return exhaustive;
    }
  }
};

describe("check-in edits and removal", () => {
  test("prefills an edit and sends current revisions without changing observation metadata", async () => {
    const current = harness();
    await current.store.start();
    current.store.beginEdit();
    const draft = current.store.getSnapshot();
    assert.ok(draft.kind === "edit-draft");
    expect(draft.draft).toEqual({
      energy: 2,
      mood: 4,
      note: "Synthetic original note",
    });
    const expectedDay = recordedView().day;

    assert.ok(expectedDay.state === "recorded");
    expect(draft.day).toEqual(expectedDay);
    current.store.setLocalTime("14:00");
    current.store.chooseObservation("2026-11-01T12:00:00Z");
    current.store.selectRating("energy", 5);
    current.store.selectRating("mood", 3);
    current.store.setNote("  Synthetic revised note  ");
    await current.store.saveChanges();
    expect(current.submitted).toEqual([
      {
        calendarDate: selection.date,
        energy: 5,
        expectedDayRevision: 3,
        expectedSettingsRevision: 7,
        kind: "edit_check_in",
        mood: 3,
        note: "Synthetic revised note",
        requestId: "00000000-0000-4000-8000-000000000001",
      },
    ]);
    const saved = current.store.getSnapshot();
    assert.ok(
      saved.kind === "committed" && saved.view.day.state === "recorded"
    );
    expect(saved.notice).toBe("updated");
    expect(saved.view.day.revision).toBe(4);
    expect(saved.view.day.checkIn).toMatchObject({
      observedAt: "2026-11-01T06:30:00Z",
      recordedAt: "2026-11-02T08:00:00Z",
      timeZone: "America/New_York",
      updatedAt: "2026-11-02T10:00:00Z",
    });
  });

  test("omits a blank edited note to remove it and rejects an oversized note", async () => {
    const current = harness();
    await current.store.start();
    current.store.beginEdit();
    current.store.setNote("x".repeat(501));
    await current.store.saveChanges();
    expect(current.submitted).toHaveLength(0);
    current.store.setNote(" \n ");
    await current.store.saveChanges();
    const [command] = current.submitted;
    assert.ok(command);
    expect(Object.hasOwn(command, "note")).toBe(false);
    const saved = current.store.getSnapshot();
    assert.ok(
      saved.kind === "committed" && saved.view.day.state === "recorded"
    );
    expect(saved.view.day.checkIn.note).toBeUndefined();
    expect(saved.notice).toBe("updated");
  });

  test("allows removal after withdrawal without a settings revision or hidden health values", async () => {
    const current = harness({}, restrictedView());
    await current.store.start();
    expect(canEditCheckIn(restrictedView())).toBe(false);
    expect(canRemoveCheckIn(restrictedView())).toBe(true);
    current.store.beginEdit();
    await current.store.saveChanges();
    await current.store.confirmRemoval();
    expect(current.submitted).toHaveLength(0);
    current.store.beginRemoval();
    expect(current.store.getSnapshot()).toEqual({
      dayRevision: 3,
      kind: "confirming-removal",
    });
    await current.store.confirmRemoval();
    expect(current.submitted).toEqual([
      {
        calendarDate: selection.date,
        expectedDayRevision: 3,
        kind: "delete_check_in",
        requestId: "00000000-0000-4000-8000-000000000001",
      },
    ]);
    expect(current.store.getSnapshot()).toEqual({
      kind: "committed",
      notice: "removed",
      view: restrictedView(false, 4),
    });
    current.store.beginRemoval();
    await current.store.confirmRemoval();
    expect(current.submitted).toHaveLength(1);
    expect(canRemoveCheckIn(restrictedView(false, 4))).toBe(false);
    expect(canRemoveCheckIn(emptyView(4))).toBe(false);
  });

  test("cancels removal by reading the current day instead of restoring cached health", async () => {
    const pending = Promise.withResolvers<CompanionDayView>();
    let reads = 0;

    const current = harness({
      day: () => {
        reads += 1;

        return reads === 1 ? Promise.resolve(recordedView()) : pending.promise;
      },
    });

    await current.store.start();
    current.store.beginRemoval();
    expect(JSON.stringify(current.store.getSnapshot())).not.toContain(
      "Synthetic original note"
    );
    current.store.cancelRemoval();
    expect(current.store.getSnapshot()).toEqual({ kind: "loading" });
    pending.resolve(restrictedView());
    await pending.promise;
    expect(current.store.getSnapshot()).toEqual({
      kind: "ready",
      view: restrictedView(),
    });
    expect(current.operations).toEqual(["day", "day"]);
    expect(current.submitted).toHaveLength(0);
  });

  test("requires reloading after an edit conflict and never automatically overwrites", async () => {
    let attempts = 0;

    const current = harness({
      submit: (command) => {
        attempts += 1;

        if (attempts === 1) {
          return Promise.reject(new AccountApiError("REVISION_CONFLICT", 409));
        }

        const view = appliedView(command, recordedView(8));
        current.setView(view);

        return Promise.resolve(resultFor(command, view));
      },
    });

    await current.store.start();
    await submitChange(current.store, "edit_check_in");
    expect(current.store.getSnapshot()).toEqual({
      kind: "conflict",
      reason: "changed",
    });
    expect(JSON.stringify(current.store.getSnapshot())).not.toContain("note");
    await current.store.retry();
    await submitChange(current.store, "edit_check_in");
    current.store.beginRemoval();
    await current.store.confirmRemoval();
    expect(current.submitted).toHaveLength(1);
    current.setView({ ...recordedView(8), settings: permission(true, 9) });
    await current.store.reload();
    await submitChange(current.store, "edit_check_in");
    expect(current.submitted[1]).toMatchObject({
      expectedDayRevision: 8,
      expectedSettingsRevision: 9,
    });
    expect(current.submitted[1]?.requestId).not.toBe(
      current.submitted[0]?.requestId
    );
  });

  test("does not report an edited check-in as current after storage withdrawal", async () => {
    const latest = restrictedView(true, 4);

    const current = harness({
      submit: (command) => {
        current.setView(latest);

        return Promise.resolve(resultFor(command, latest));
      },
    });

    await current.store.start();
    await submitChange(current.store, "edit_check_in");
    expect(current.store.getSnapshot()).toEqual({
      kind: "committed",
      notice: "reconciled",
      view: latest,
    });
    expect(JSON.stringify(current.store.getSnapshot())).not.toContain("note");
    current.store.beginEdit();
    await current.store.saveChanges();
    expect(current.submitted).toHaveLength(1);
    current.store.beginRemoval();
    expect(current.store.getSnapshot().kind).toBe("confirming-removal");
  });

  test("does not call a completed creation saved when its current record is already removed", async () => {
    const latest = emptyView(2);

    const current = harness(
      {
        submit: (command) => {
          current.setView(latest);

          return Promise.resolve(resultFor(command, latest));
        },
      },
      emptyView(0)
    );

    await current.store.start();
    current.store.beginDraft();
    current.store.selectRating("energy", 2);
    current.store.selectRating("mood", 4);
    current.store.setLocalTime("14:00");
    await current.store.save();
    expect(current.store.getSnapshot()).toEqual({
      kind: "committed",
      notice: "reconciled",
      view: latest,
    });
  });

  test("does not remove a newer check-in after a removal conflict", async () => {
    const current = harness({
      submit: () =>
        Promise.reject(new AccountApiError("REVISION_CONFLICT", 409)),
    });

    await current.store.start();
    await submitChange(current.store, "delete_check_in");
    expect(current.store.getSnapshot()).toEqual({
      kind: "conflict",
      reason: "changed",
    });
    await current.store.retry();
    await submitChange(current.store, "delete_check_in");
    expect(current.submitted).toHaveLength(1);
    current.setView(recordedView(5));
    await current.store.reload();
    expect(current.store.getSnapshot()).toEqual({
      kind: "ready",
      view: recordedView(5),
    });
    expect(current.submitted).toHaveLength(1);
  });

  test("allows an explicit new check-in at the removal revision", async () => {
    const current = harness();
    await current.store.start();
    await submitChange(current.store, "delete_check_in");
    current.store.beginDraft();
    const draft = current.store.getSnapshot();
    assert.ok(draft.kind === "draft");
    expect(draft.day.revision).toBe(4);
    expect(draft.draft.energy).toBeNull();
    expect(draft.draft.mood).toBeNull();
    expect(draft.draft.note).toBe("");
    current.store.selectRating("energy", 1);
    current.store.selectRating("mood", 2);
    current.store.setLocalTime("14:00");
    await current.store.save();
    expect(current.submitted[1]).toMatchObject({
      expectedDayRevision: 4,
      kind: "create_check_in",
    });
    const state = current.store.getSnapshot();
    assert.ok(state.kind === "committed");
    expect(state.view.day.revision).toBe(5);
    expect(state.notice).toBe("saved");
  });

  test("clears edit drafts and removal confirmation when their account or day retires", async () => {
    const editing = harness();
    await editing.store.start();
    editing.store.beginEdit();
    editing.store.setNote("Synthetic unsaved edit");
    editing.store.retire();
    expect(editing.store.getSnapshot()).toEqual({ kind: "loading" });
    await editing.store.saveChanges();
    expect(editing.submitted).toHaveLength(0);

    const removing = harness();
    await removing.store.start();
    removing.store.beginRemoval();
    removing.store.retire();
    await removing.store.confirmRemoval();
    expect(removing.store.getSnapshot()).toEqual({ kind: "loading" });
    expect(removing.submitted).toHaveLength(0);
  });

  for (const kind of lifecycleKinds) {
    test(`${kind} waits for both commit and a current day before reporting success`, async () => {
      const committed = Promise.withResolvers<CheckInCommandResult>();
      const refreshed = Promise.withResolvers<CompanionDayView>();
      let reads = 0;

      const current = harness({
        day: () => {
          reads += 1;

          return reads === 1
            ? Promise.resolve(recordedView())
            : refreshed.promise;
        },
        submit: () => committed.promise,
      });

      await current.store.start();
      const saving = submitChange(current.store, kind);
      const [command] = current.submitted;
      assert.ok(command);
      expect(current.store.getSnapshot()).toEqual({
        command,
        kind: "submitting",
        phase: "submit",
      });
      await current.store.saveChanges();
      await current.store.confirmRemoval();
      expect(current.submitted).toHaveLength(1);
      const view = appliedView(command, recordedView());
      committed.resolve(resultFor(command, view));
      await committed.promise;
      expect(current.store.getSnapshot()).toEqual({
        command,
        kind: "submitting",
        phase: "refresh",
      });
      refreshed.resolve(view);
      await saving;
      expect(current.store.getSnapshot()).toEqual({
        kind: "committed",
        notice: kind === "edit_check_in" ? "updated" : "removed",
        view,
      });
    });

    test(`${kind} checks the receipt before replaying the exact uncertain body`, async () => {
      let attempts = 0;

      const current = harness({
        submit: (command) => {
          attempts += 1;

          if (attempts === 1) {
            return Promise.reject(new TypeError("Synthetic lost response"));
          }

          const view = appliedView(command, recordedView());
          current.setView(view);

          return Promise.resolve(resultFor(command, view));
        },
      });

      await current.store.start();
      await submitChange(current.store, kind);
      const [command] = current.submitted;
      assert.ok(command);
      current.store.beginEdit();
      current.store.beginRemoval();
      current.store.setNote("Synthetic forbidden replacement");
      await current.store.reload();
      await current.store.saveChanges();
      await current.store.confirmRemoval();
      expect(current.submitted).toHaveLength(1);
      await current.store.retry();
      expect(current.operations).toEqual([
        "day",
        "submit",
        "receipt",
        "submit",
        "day",
      ]);
      expect(current.submitted[1]).toBe(command);
      expect(current.store.getSnapshot()).toMatchObject({
        kind: "committed",
        notice: "reconciled",
      });
    });

    test(`${kind} reconciles a found receipt with newer state without replaying`, async () => {
      const latest =
        kind === "delete_check_in" ? recordedView(6) : emptyView(5);

      const current = harness({
        result: () => {
          const [command] = current.submitted;
          assert.ok(command);

          return Promise.resolve(resultFor(command, latest));
        },
        submit: () => Promise.reject(new TypeError("Synthetic lost response")),
      });

      await current.store.start();
      await submitChange(current.store, kind);
      current.setView(latest);
      await current.store.retry();
      expect(current.submitted).toHaveLength(1);
      expect(current.operations).toEqual(["day", "submit", "receipt", "day"]);
      expect(current.store.getSnapshot()).toEqual({
        kind: "committed",
        notice: "reconciled",
        view: latest,
      });
    });

    test(`${kind} reports current state when a successful response has already been superseded`, async () => {
      const latest =
        kind === "delete_check_in" ? recordedView(6) : emptyView(5);

      const current = harness({
        submit: (command) => {
          current.setView(latest);

          return Promise.resolve(resultFor(command, latest));
        },
      });

      await current.store.start();
      await submitChange(current.store, kind);
      expect(current.store.getSnapshot()).toEqual({
        kind: "committed",
        notice: "reconciled",
        view: latest,
      });
    });

    test(`${kind} retries only the current day read after a known commit`, async () => {
      let reads = 0;

      const current = harness({
        day: () => {
          reads += 1;

          if (reads === 1) {
            return Promise.resolve(recordedView());
          }

          if (reads === 2) {
            return Promise.reject(
              new TypeError("Synthetic refresh unavailable")
            );
          }

          const [command] = current.submitted;
          assert.ok(command);

          return Promise.resolve(appliedView(command, recordedView()));
        },
      });

      await current.store.start();
      await submitChange(current.store, kind);
      expect(current.store.getSnapshot()).toMatchObject({
        kind: "uncertain",
        outcome: "committed",
      });
      await current.store.retry();
      expect(current.operations).toEqual(["day", "submit", "day", "day"]);
      expect(current.submitted).toHaveLength(1);
    });

    test(`${kind} does not replay while its receipt is unavailable`, async () => {
      const current = harness({
        result: () => Promise.reject(new AccountApiError("UNAVAILABLE", 503)),
        submit: () => Promise.reject(new TypeError("Synthetic lost response")),
      });

      await current.store.start();
      await submitChange(current.store, kind);
      await current.store.retry();
      expect(current.operations).toEqual(["day", "submit", "receipt"]);
      expect(current.submitted).toHaveLength(1);
      expect(current.store.getSnapshot()).toMatchObject({
        kind: "uncertain",
        outcome: "unknown",
      });
    });

    test(`${kind} ignores a delayed mutation after retirement`, async () => {
      const pending = Promise.withResolvers<CheckInCommandResult>();
      const current = harness({ submit: () => pending.promise });
      await current.store.start();
      const saving = submitChange(current.store, kind);
      const [command] = current.submitted;
      assert.ok(command);
      current.store.retire();
      pending.resolve(resultFor(command, appliedView(command, recordedView())));
      await saving;
      expect(current.signals[1]?.aborted).toBe(true);
      expect(current.operations).toEqual(["day", "submit"]);
      expect(current.store.getSnapshot()).toEqual({ kind: "loading" });
    });

    test(`${kind} retires receipt lookup before it can replay`, async () => {
      const pending = Promise.withResolvers<CheckInCommandResult>();

      const current = harness({
        result: () => pending.promise,
        submit: () => Promise.reject(new TypeError("Synthetic lost response")),
      });

      await current.store.start();
      await submitChange(current.store, kind);
      const retrying = current.store.retry();
      current.store.retire();
      pending.reject(new AccountApiError("NOT_FOUND", 404));
      await retrying;
      expect(current.signals[2]?.aborted).toBe(true);
      expect(current.operations).toEqual(["day", "submit", "receipt"]);
      expect(current.store.getSnapshot()).toEqual({ kind: "loading" });
    });

    test(`${kind} retires a committed refresh before it restores health`, async () => {
      const pending = Promise.withResolvers<CompanionDayView>();
      let reads = 0;

      const current = harness({
        day: () => {
          reads += 1;

          return reads === 1
            ? Promise.resolve(recordedView())
            : pending.promise;
        },
      });

      await current.store.start();
      const saving = submitChange(current.store, kind);
      await Promise.resolve();
      current.store.retire();
      pending.resolve(recordedView(6));
      await saving;
      expect(current.store.getSnapshot()).toEqual({ kind: "loading" });
      expect(current.submitted).toHaveLength(1);
    });
  }
});
