import { ExtensionStorage } from "@bacons/apple-targets";
import type { DaySummary } from "@gloups/contracts";
import { Platform } from "react-native";

/** Shared with the widget target, see targets/widget. */
const APP_GROUP = "group.app.gloups.health";
const KIND = "GloupsWidget";

/** What the widget holds, so an unchanged day costs neither a write nor a redraw. */
let shared: string | null = null;

/**
 * Only iOS has the widget. Without the native module, as in the tests, the
 * package answers every call with nothing.
 */
const extensionStorage = (): typeof ExtensionStorage | null =>
  Platform.OS === "ios" ? ExtensionStorage : null;

/**
 * Hands a day's figures to the home screen widget, and asks it to redraw.
 * `date` is the day the summary was read for: the widget shows nothing for a
 * day that is not its own.
 */
export const shareDay = (summary: DaySummary, date: string): void => {
  const payload = JSON.stringify({
    bonus:
      summary.objectiveSource === "measured"
        ? Math.max(0, summary.movingKcal - summary.usualMovingKcal)
        : 0,
    budget: summary.budgetKcal,
    date,
    eaten: summary.consumedKcal,
    moved: summary.activeDoneKcal,
    remaining: summary.remainingKcal,
    usual:
      summary.usualSource === "watch" || summary.activeDoneKcal > 0
        ? summary.usualMovingKcal
        : 0,
  });

  if (payload === shared) {
    return;
  }

  const storage = extensionStorage();

  if (storage === null) {
    return;
  }

  try {
    new storage(APP_GROUP).set("day", payload);
    storage.reloadWidget(KIND);
    shared = payload;
  } catch {
    // A widget that misses one update is no reason to disturb the day screen.
  }
};

/** Empties the widget, for an account being erased. */
export const clearWidget = (): void => {
  shared = null;

  const storage = extensionStorage();

  if (storage === null) {
    return;
  }

  try {
    new storage(APP_GROUP).remove("day");
    storage.reloadWidget(KIND);
  } catch {
    // Nothing shared, nothing to clear.
  }
};

/** The widget speaks the app's language, which can differ from the phone's. */
export const shareLanguage = (language: string): void => {
  const storage = extensionStorage();

  if (storage === null) {
    return;
  }

  try {
    new storage(APP_GROUP).set("language", language);
    storage.reloadWidget(KIND);
  } catch {
    // The widget keeps the phone's language until the next launch.
  }
};
