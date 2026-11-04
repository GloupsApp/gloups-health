import { describe, expect, test } from "bun:test";
import assert from "node:assert/strict";

import type {
  CompanionCommand,
  CompanionCommandResult,
  CompanionSettings,
} from "@gloups/shared/contracts";
import { AccountApiError } from "@gloups/shared/contracts/client";

import { createCompanionSettingsStore } from "../src/companion-settings-store";

type SettingsCommand = Extract<CompanionCommand, { kind: "settings" }>;

type SettingsClient = Parameters<
  typeof createCompanionSettingsStore
>[0]["client"];

const emptySettings: CompanionSettings = {
  focus: null,
  revision: 0,
  storage: null,
};

const decidedSettings = (
  granted: boolean,
  revision = 1
): CompanionSettings => ({
  focus: "sleep_consistency",
  revision,
  storage: {
    decidedAt: "2026-11-02T18:00:00Z",
    granted,
    purpose: "health_record_storage",
    wordingVersion: "health-storage-v1",
  },
});

const commandResult = (
  command: SettingsCommand,
  settings = decidedSettings(command.storage.granted)
): CompanionCommandResult => ({
  appliedRevision: settings.revision,
  requestId: command.requestId,
  settings,
});

const harness = (overrides: Partial<SettingsClient> = {}) => {
  const submitted: SettingsCommand[] = [];
  const receipts: string[] = [];
  const signals: (AbortSignal | undefined)[] = [];
  let authenticationRequests = 0;
  let settingsReads = 0;
  let identities = 0;

  const client: SettingsClient = {
    result: () => Promise.reject(new AccountApiError("NOT_FOUND", 404)),
    settings: () => Promise.resolve(emptySettings),
    submit: (command) => Promise.resolve(commandResult(command)),
    ...overrides,
  };

  const store = createCompanionSettingsStore({
    client: {
      result: (requestId, signal) => {
        receipts.push(requestId);
        signals.push(signal);

        return client.result(requestId, signal);
      },
      settings: (signal) => {
        settingsReads += 1;
        signals.push(signal);

        return client.settings(signal);
      },
      submit: (command, signal) => {
        submitted.push(command);
        signals.push(signal);

        return client.submit(command, signal);
      },
    },
    newRequestId: () => {
      identities += 1;

      return `00000000-0000-4000-8000-${String(identities).padStart(12, "0")}`;
    },
    onAuthenticationRequired: () => {
      authenticationRequests += 1;
    },
  });

  return {
    authenticationRequests: () => authenticationRequests,
    receipts,
    settingsReads: () => settingsReads,
    signals,
    store,
    submitted,
  };
};

const chooseStorageStep = (
  store: ReturnType<typeof createCompanionSettingsStore>
) => {
  store.beginDraft();
  store.selectFocus("sleep_consistency");
  store.continueToStorage();
};

describe("companion settings", () => {
  test("saves only after an explicit storage choice and API confirmation", async () => {
    const pending = Promise.withResolvers<CompanionCommandResult>();
    const { store, submitted } = harness({ submit: () => pending.promise });
    await store.start();
    store.beginDraft();
    store.selectFocus("sleep_consistency");
    await store.save(true);
    expect(submitted).toHaveLength(0);
    store.continueToStorage();
    const saving = store.save(false);
    expect(store.getSnapshot().kind).toBe("submitting");
    await store.save(true);
    expect(submitted).toHaveLength(1);
    const [command] = submitted;
    expect(command).toBeDefined();

    assert.ok(command, "Storage choice dispatches a command");

    expect(command).toEqual({
      expectedSettingsRevision: 0,
      focus: "sleep_consistency",
      kind: "settings",
      requestId: "00000000-0000-4000-8000-000000000001",
      storage: { granted: false, wordingVersion: "health-storage-v1" },
    });
    pending.resolve(commandResult(command, decidedSettings(false)));
    await saving;
    expect(store.getSnapshot()).toEqual({
      kind: "ready",
      notice: "saved",
      settings: decidedSettings(false),
    });
  });

  test("skips focus and declines storage without handing off authentication", async () => {
    const current = harness({
      submit: (command) =>
        Promise.resolve(
          commandResult(command, { ...decidedSettings(false), focus: null })
        ),
    });

    await current.store.start();
    current.store.beginDraft();
    current.store.skipFocus();
    await current.store.save(false);
    expect(current.submitted[0]?.focus).toBeNull();
    expect(current.store.getSnapshot()).toEqual({
      kind: "ready",
      notice: "saved",
      settings: { ...decidedSettings(false), focus: null },
    });
    expect(current.authenticationRequests()).toBe(0);
  });

  test("revisits granted storage and commits withdrawal with the current revision", async () => {
    const previous = decidedSettings(true, 4);
    const withdrawn = decidedSettings(false, 5);

    const current = harness({
      settings: () => Promise.resolve(previous),
      submit: (command) => Promise.resolve(commandResult(command, withdrawn)),
    });

    await current.store.start();
    current.store.beginDraft();
    current.store.continueToStorage();
    await current.store.save(false);
    expect(current.submitted[0]?.expectedSettingsRevision).toBe(4);
    expect(current.submitted[0]?.focus).toBe(previous.focus);
    expect(current.submitted[0]?.storage.granted).toBe(false);
    expect(current.store.getSnapshot()).toEqual({
      kind: "ready",
      notice: "saved",
      settings: withdrawn,
    });
    expect(current.authenticationRequests()).toBe(0);
  });

  test("cancels an unsaved focus and reads current policy on a new mount", async () => {
    let reads = 0;
    const latest = decidedSettings(false, 6);

    const current = harness({
      settings: () => {
        reads += 1;

        return Promise.resolve(reads === 1 ? emptySettings : latest);
      },
    });

    await current.store.start();
    current.store.beginDraft();
    current.store.selectFocus("everyday_movement");
    current.store.cancelDraft();
    expect(current.store.getSnapshot()).toEqual({
      kind: "ready",
      notice: null,
      settings: emptySettings,
    });
    expect(current.submitted).toHaveLength(0);
    current.store.retire();
    await current.store.start();
    expect(current.store.getSnapshot()).toEqual({
      kind: "ready",
      notice: null,
      settings: latest,
    });
  });

  test("replays the exact uncertain command after a missing receipt and refreshes policy", async () => {
    let attempts = 0;
    let reads = 0;
    const latest = decidedSettings(false, 3);

    const current = harness({
      settings: () => {
        reads += 1;

        return Promise.resolve(reads === 1 ? emptySettings : latest);
      },
      submit: (command) => {
        attempts += 1;

        if (attempts === 1) {
          return Promise.reject(new TypeError("Synthetic lost response"));
        }

        return Promise.resolve(commandResult(command));
      },
    });

    await current.store.start();
    chooseStorageStep(current.store);
    await current.store.save(true);
    expect(current.store.getSnapshot().kind).toBe("uncertain");
    current.store.beginDraft();
    await current.store.reload();
    await current.store.save(false);
    expect(current.submitted).toHaveLength(1);
    await current.store.retry();
    expect(current.submitted).toHaveLength(2);
    expect(current.submitted[1]).toBe(current.submitted[0]);
    expect(current.receipts).toEqual(["00000000-0000-4000-8000-000000000001"]);
    expect(current.store.getSnapshot()).toEqual({
      kind: "ready",
      notice: "reconciled",
      settings: latest,
    });
  });

  test("uses a found receipt without redispatch and blocks duplicate reconciliation", async () => {
    const receipt = Promise.withResolvers<CompanionCommandResult>();
    const latest = decidedSettings(false, 4);
    let reads = 0;

    const current = harness({
      result: () => receipt.promise,
      settings: () => {
        reads += 1;

        return Promise.resolve(reads === 1 ? emptySettings : latest);
      },
      submit: () => Promise.reject(new TypeError("Synthetic lost response")),
    });

    await current.store.start();
    chooseStorageStep(current.store);
    await current.store.save(true);
    const checking = current.store.retry();
    await current.store.retry();
    expect(current.receipts).toHaveLength(1);
    const [command] = current.submitted;

    assert.ok(command, "Storage choice dispatches a command");

    receipt.resolve(commandResult(command));
    await checking;
    expect(current.submitted).toHaveLength(1);
    expect(current.store.getSnapshot()).toEqual({
      kind: "ready",
      notice: "reconciled",
      settings: latest,
    });
  });

  test("keeps an uncertain command when the receipt read is rate limited", async () => {
    const current = harness({
      result: () => Promise.reject(new AccountApiError("RATE_LIMITED", 429)),
      submit: () => Promise.reject(new TypeError("Synthetic lost response")),
    });

    await current.store.start();
    chooseStorageStep(current.store);
    await current.store.save(true);
    await current.store.retry();
    expect(current.submitted).toHaveLength(1);
    const [command] = current.submitted;
    assert.ok(command, "Storage choice dispatches a command");
    expect(current.store.getSnapshot()).toEqual({
      command,
      kind: "uncertain",
      outcome: "unknown",
      settings: emptySettings,
    });
    current.store.beginDraft();
    await current.store.save(false);
    expect(current.submitted).toHaveLength(1);
  });

  test("retries only the current settings read after a confirmed receipt", async () => {
    let reads = 0;
    const latest = decidedSettings(false, 5);

    const current = harness({
      result: (requestId) =>
        Promise.resolve({
          appliedRevision: 1,
          requestId,
          settings: decidedSettings(true),
        }),
      settings: () => {
        reads += 1;

        if (reads === 2) {
          return Promise.reject(new TypeError("Synthetic offline refresh"));
        }

        return Promise.resolve(reads === 1 ? emptySettings : latest);
      },
      submit: () => Promise.reject(new TypeError("Synthetic lost response")),
    });

    await current.store.start();
    chooseStorageStep(current.store);
    await current.store.save(true);
    await current.store.retry();
    const [command] = current.submitted;
    assert.ok(command, "Storage choice dispatches a command");
    expect(current.store.getSnapshot()).toEqual({
      command,
      kind: "uncertain",
      outcome: "committed",
      settings: emptySettings,
    });
    await current.store.retry();
    expect(current.submitted).toHaveLength(1);
    expect(current.receipts).toHaveLength(1);
    expect(current.store.getSnapshot()).toEqual({
      kind: "ready",
      notice: "reconciled",
      settings: latest,
    });
  });

  test("requires a reload after a conflict and uses the reloaded revision", async () => {
    let attempts = 0;
    let reads = 0;
    const latest = decidedSettings(false, 7);

    const current = harness({
      settings: () => {
        reads += 1;

        return Promise.resolve(reads === 1 ? emptySettings : latest);
      },
      submit: (command) => {
        attempts += 1;

        if (attempts === 1) {
          return Promise.reject(new AccountApiError("REVISION_CONFLICT", 409));
        }

        return Promise.resolve(
          commandResult(command, decidedSettings(false, 8))
        );
      },
    });

    await current.store.start();
    chooseStorageStep(current.store);
    await current.store.save(true);
    expect(current.store.getSnapshot().kind).toBe("conflict");
    chooseStorageStep(current.store);
    await current.store.save(true);
    await current.store.retry();
    expect(current.submitted).toHaveLength(1);
    await current.store.reload();
    chooseStorageStep(current.store);
    await current.store.save(false);
    expect(current.submitted[1]?.expectedSettingsRevision).toBe(7);
    expect(current.submitted[1]?.requestId).not.toBe(
      current.submitted[0]?.requestId
    );
    expect(current.store.getSnapshot().kind).toBe("ready");
  });

  test("retires a delayed settings read and clears the previous account state", async () => {
    const pending = Promise.withResolvers<CompanionSettings>();
    const current = harness({ settings: () => pending.promise });
    const loading = current.store.start();
    current.store.retire();
    pending.resolve(decidedSettings(true));
    await loading;
    expect(current.signals[0]?.aborted).toBe(true);
    expect(current.store.getSnapshot()).toEqual({ kind: "loading" });
    await current.store.reload();
    expect(current.settingsReads()).toBe(1);
    const nextAccount = harness();
    await nextAccount.store.start();
    expect(nextAccount.store.getSnapshot()).toEqual({
      kind: "ready",
      notice: null,
      settings: emptySettings,
    });
  });

  test("retires an accepted save before it can restore settings", async () => {
    const pending = Promise.withResolvers<CompanionCommandResult>();
    const current = harness({ submit: () => pending.promise });
    await current.store.start();
    chooseStorageStep(current.store);
    const saving = current.store.save(true);
    const [command] = current.submitted;

    assert.ok(command, "Storage choice dispatches a command");

    current.store.retire();
    pending.resolve(commandResult(command));
    await saving;
    expect(current.signals[1]?.aborted).toBe(true);
    expect(current.store.getSnapshot()).toEqual({ kind: "loading" });
    await current.store.save(false);
    expect(current.submitted).toHaveLength(1);
  });

  test("retires receipt reconciliation before a new policy read", async () => {
    const pending = Promise.withResolvers<CompanionCommandResult>();

    const current = harness({
      result: () => pending.promise,
      submit: () => Promise.reject(new TypeError("Synthetic lost response")),
    });

    await current.store.start();
    chooseStorageStep(current.store);
    await current.store.save(true);
    const checking = current.store.retry();
    const [command] = current.submitted;

    assert.ok(command, "Storage choice dispatches a command");

    current.store.retire();
    pending.resolve(commandResult(command));
    await checking;
    expect(current.settingsReads()).toBe(1);
    expect(current.store.getSnapshot()).toEqual({ kind: "loading" });
  });

  test("hands authentication failures to the existing account gate", async () => {
    const current = harness({
      settings: () => Promise.reject(new AccountApiError("AUTH_REQUIRED", 401)),
    });

    await current.store.start();
    expect(current.authenticationRequests()).toBe(1);
    expect(current.store.getSnapshot()).toEqual({ kind: "loading" });
  });

  test("ignores a retired authentication error", async () => {
    const pending = Promise.withResolvers<CompanionSettings>();
    const current = harness({ settings: () => pending.promise });
    const loading = current.store.start();
    current.store.retire();
    pending.reject(new AccountApiError("EMAIL_UNVERIFIED", 403));
    await loading;
    expect(current.authenticationRequests()).toBe(0);
    expect(current.store.getSnapshot()).toEqual({ kind: "loading" });
  });
});
