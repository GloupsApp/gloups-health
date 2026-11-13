import AsyncStorage from "@react-native-async-storage/async-storage";

import { apiFetch } from "@/api/client";
import { hasHealthConsent } from "@/privacy/consent";

import { getHealthBridge } from "./bridge";
import { readPreferences } from "./preferences";
import { healthConnected, pullFromHealth } from "./sync";
import type { SyncOutcome } from "./sync";

const LAST_SYNC_KEY = "gloups.health.lastSync";

/** Set once the scale's past has been read, whenever the app was installed. */
const WEIGHTS_BACKFILLED_KEY = "gloups.health.weightsBackfilled";

/** Reading HealthKit costs battery, so a foreground return does not re-read. */
const QUIET_PERIOD_MS = 5 * 60 * 1000;

export const lastSyncedAt = async (): Promise<Date | null> => {
  const stored = await AsyncStorage.getItem(LAST_SYNC_KEY);

  return stored === null ? null : new Date(stored);
};

const runSync = async (force: boolean): Promise<SyncOutcome | null> => {
  // Never connected means never asked: the sheet only rises from a tap.
  if (!(await healthConnected())) {
    return { daysWritten: 0, status: "denied", weightsWritten: 0 };
  }

  if (!(await hasHealthConsent())) {
    return null;
  }

  const last = await lastSyncedAt();

  if (
    !force &&
    last !== null &&
    Date.now() - last.getTime() < QUIET_PERIOD_MS
  ) {
    return null;
  }

  const [preferences, backfilled] = await Promise.all([
    readPreferences(),
    AsyncStorage.getItem(WEIGHTS_BACKFILLED_KEY),
  ]);

  const backfill = preferences.weight && backfilled === null;

  const outcome = await pullFromHealth(
    getHealthBridge(),
    {
      sync: (payload) =>
        apiFetch("/health/sync", {
          body: JSON.stringify(payload),
          headers: { "content-type": "application/json" },
          method: "POST",
        }),
    },
    new Date(),
    preferences,
    backfill
  );

  // Only a real read moves the clock: a denied or absent store would otherwise
  // hold the quiet period open forever.
  if (outcome.status === "synced") {
    await AsyncStorage.setItem(LAST_SYNC_KEY, new Date().toISOString());

    if (backfill) {
      await AsyncStorage.setItem(WEIGHTS_BACKFILLED_KEY, "true");
    }
  }

  return outcome;
};

/** The read in progress: launch, the foreground return and the observer often fire together. */
let syncInFlight: Promise<SyncOutcome | null> | null = null;

/**
 * Reads Apple Santé and pushes it up, without ever surfacing a failure: this
 * runs behind the day screen, and a watch that says nothing must not produce
 * an error the person did not ask for. A caller arriving mid-read joins it.
 */
export const syncHealth = async (
  options: { force?: boolean } = {}
): Promise<SyncOutcome | null> => {
  if (syncInFlight !== null) {
    return syncInFlight;
  }

  syncInFlight = runSync(options.force === true);

  try {
    return await syncInFlight;
  } finally {
    syncInFlight = null;
  }
};
