import type { DaySummary } from "@gloups/contracts";
import { Platform } from "react-native";

/** Shared with the widget target, see targets/widget. */
const APP_GROUP = "group.app.gloups.health";
const KIND = "GloupsWidget";

/** What the widget holds, so an unchanged day costs neither a write nor a redraw. */
let shared: string | null = null;

type Storage = typeof import("@bacons/apple-targets").ExtensionStorage;

function extensionStorage(): Storage | null {
  if (Platform.OS !== "ios") {
    return null;
  }
  try {
    // Resolved lazily: the native module only exists in a device build, not in the tests.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (
      require("@bacons/apple-targets") as typeof import("@bacons/apple-targets")
    ).ExtensionStorage;
  } catch {
    return null;
  }
}

/**
 * Hands a day's figures to the home screen widget, and asks it to redraw.
 * `date` is the day the summary was read for: the widget shows nothing for a
 * day that is not its own.
 */
export function shareDay(summary: DaySummary, date: string): void {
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

  const ExtensionStorage = extensionStorage();

  if (ExtensionStorage === null) {
    return;
  }
  try {
    new ExtensionStorage(APP_GROUP).set("day", payload);
    ExtensionStorage.reloadWidget(KIND);
    shared = payload;
  } catch {
    // A widget that misses one update is no reason to disturb the day screen.
  }
}

/** Empties the widget, for an account being erased. */
export function clearWidget(): void {
  shared = null;
  const ExtensionStorage = extensionStorage();

  if (ExtensionStorage === null) {
    return;
  }
  try {
    new ExtensionStorage(APP_GROUP).remove("day");
    ExtensionStorage.reloadWidget(KIND);
  } catch {
    // Nothing shared, nothing to clear.
  }
}

/** The widget speaks the app's language, which can differ from the phone's. */
export function shareLanguage(language: string): void {
  const ExtensionStorage = extensionStorage();

  if (ExtensionStorage === null) {
    return;
  }
  try {
    new ExtensionStorage(APP_GROUP).set("language", language);
    ExtensionStorage.reloadWidget(KIND);
  } catch {
    // The widget keeps the phone's language until the next launch.
  }
}
