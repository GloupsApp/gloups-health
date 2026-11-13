import type { Meal } from "@gloups/contracts";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { getHealthBridge } from "./bridge";
import type { HealthBridge, MealExport, WeightReading } from "./bridge";
import { DEFAULT_PREFERENCES, readPreferences } from "./preferences";
import type { HealthPreferences } from "./preferences";

export interface HealthApi {
  sync: (payload: {
    activity: { date: string; activeKcal: number; steps: number }[];
    weights: { measuredAt: string; kg: number }[];
  }) => Promise<{
    daysWritten: number;
    weightsWritten: number;
    weightsSkipped: number;
  }>;
}

export interface SyncOutcome {
  status: "synced" | "unavailable" | "denied" | "failed";
  daysWritten: number;
  weightsWritten: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const LOOKBACK_DAYS = 14;

/** How far back the scale is read once, so the curve starts before the app did. */
const WEIGHT_BACKFILL_DAYS = 730;

const EMPTY: Omit<SyncOutcome, "status"> = {
  daysWritten: 0,
  weightsWritten: 0,
};

const CONNECTED_KEY = "gloups.health.connected";

/** Written by every sync that read something, before connecting was remembered. */
const LAST_SYNC_KEY = "gloups.health.lastSync";

/**
 * Shows the Health sheet, from a tap that asked for it (onboarding, settings),
 * and remembers the answer: a background sync must never raise the sheet.
 */
export const connectHealth = async (
  bridge: HealthBridge | null
): Promise<boolean> => {
  if (!bridge || !(await bridge.isAvailable())) {
    return false;
  }

  const granted = await bridge.requestPermissions();

  if (granted) {
    await AsyncStorage.setItem(CONNECTED_KEY, "true");
  }

  return granted;
};

/** A stored key, whichever way the store says it holds nothing. */
const isStored = (value: string | null | undefined): boolean =>
  value !== null && value !== undefined;

/** Whether the person ever said yes; a sync from earlier versions counts as one. */
export const healthConnected = async (): Promise<boolean> => {
  const stored = await AsyncStorage.getMany([CONNECTED_KEY, LAST_SYNC_KEY]);

  return isStored(stored[CONNECTED_KEY]) || isStored(stored[LAST_SYNC_KEY]);
};

/**
 * Reads the last two weeks and pushes them up. Short window on purpose: the
 * point is today's budget, not rebuilding a year of history on every launch.
 * Weights alone go back two years when `backfill` asks for it, once. Reads
 * only what was granted: asking is connectHealth's job.
 */
export const pullFromHealth = async (
  bridge: HealthBridge | null,
  api: HealthApi,
  now: Date = new Date(),
  preferences: HealthPreferences = DEFAULT_PREFERENCES,
  backfill = false
): Promise<SyncOutcome> => {
  if (!bridge || !(await bridge.isAvailable())) {
    return { status: "unavailable", ...EMPTY };
  }

  const since = new Date(now.getTime() - LOOKBACK_DAYS * DAY_MS).toISOString();

  const weightsSince = backfill
    ? new Date(now.getTime() - WEIGHT_BACKFILL_DAYS * DAY_MS).toISOString()
    : since;

  try {
    // A preference that is off means the data never leaves the phone.
    const [activity, weights] = await Promise.all([
      preferences.activity || preferences.steps
        ? bridge.readActivity(since)
        : [],
      preferences.weight ? bridge.readWeights(weightsSince) : [],
    ]);

    if (activity.length === 0 && weights.length === 0) {
      return { status: "synced", ...EMPTY };
    }

    const written = await api.sync({
      activity: activity.map((day) => ({
        activeKcal: preferences.activity ? day.activeKcal : 0,
        date: day.date,
        steps: preferences.steps ? day.steps : 0,
      })),
      weights,
    });

    return {
      daysWritten: written.daysWritten,
      status: "synced",
      weightsWritten: written.weightsWritten,
    };
  } catch {
    return { status: "failed", ...EMPTY };
  }
};

/** What Health is told about a meal: the totals, under the meal's own id. */
export const exportOf = (meal: Meal): MealExport => ({
  carbG: meal.carbG,
  eatenAt: new Date(meal.eatenAt).toISOString(),
  fatG: meal.fatG,
  id: meal.id,
  kcal: meal.totalKcal,
  proteinG: meal.proteinG,
  title: meal.title,
});

/**
 * Writes to one meal run one after the other: a rewrite deletes then saves,
 * and two of them interleaved would leave the calories twice. Only the latest
 * figures are written once the previous write is through.
 */
const mealChains = new Map<string, Promise<boolean>>();
const latestExport = new Map<string, MealExport | null>();

/** What Health holds for each meal written this session, to skip a rewrite of the same. */
const written = new Map<string, string>();

const onMealChain = (
  mealId: string,
  step: () => Promise<boolean>
): Promise<boolean> => {
  // A step that throws counts as a failed write, so the chain never rejects.
  const guarded = () => step().catch(() => false);

  const run = (mealChains.get(mealId) ?? Promise.resolve(true)).then(
    guarded,
    guarded
  );

  mealChains.set(mealId, run);
  void run.finally(() => {
    if (mealChains.get(mealId) === run) {
      mealChains.delete(mealId);
    }
  });

  return run;
};

/**
 * Whether Health takes this kind of write. HealthKit and storage can reject
 * from native code with no stack; a write nobody awaits must not leak that.
 */
const writesWanted = async (
  bridge: HealthBridge | null,
  kind: "writeMeals" | "writeWeights"
): Promise<HealthBridge | null> => {
  try {
    if (!bridge || !(await bridge.isAvailable())) {
      return null;
    }

    const preferences = await readPreferences();

    return preferences[kind] ? bridge : null;
  } catch {
    return null;
  }
};

/** A meal that is gone must not keep counting in Health. */
export const forgetMealInHealth = async (
  target: HealthBridge | null,
  mealId: string
): Promise<void> => {
  const bridge = await writesWanted(target, "writeMeals");

  if (!bridge) {
    return;
  }

  latestExport.set(mealId, null);
  await onMealChain(mealId, async () => {
    // A write asked after this forget stays asked.
    if (latestExport.get(mealId) === null) {
      latestExport.delete(mealId);
    }

    written.delete(mealId);

    try {
      await bridge.forgetMeal(mealId);
    } catch {
      // Best effort, like the write.
    }

    return true;
  });
};

/** Writing back is best effort: a failure must never block adding a meal. */
export const pushMealToHealth = async (
  target: HealthBridge | null,
  meal: MealExport
): Promise<boolean> => {
  const bridge = await writesWanted(target, "writeMeals");

  if (!bridge) {
    return false;
  }

  latestExport.set(meal.id, meal);

  return onMealChain(meal.id, async () => {
    const latest = latestExport.get(meal.id);

    // A later call already wrote the latest figures, or the meal was forgotten since.
    if (latest === undefined || latest === null) {
      return latest === undefined;
    }

    latestExport.delete(meal.id);

    const signature = JSON.stringify(latest);

    if (written.get(latest.id) === signature) {
      return true;
    }

    try {
      await bridge.writeMeal(latest);
      written.set(latest.id, signature);

      return true;
    } catch {
      written.delete(latest.id);

      return false;
    }
  });
};

/** Every path that makes or changes a meal hands it here, so Health hears of all of them. */
export const mirrorMealToHealth = (meal: Meal): void => {
  void pushMealToHealth(getHealthBridge(), exportOf(meal));
};

/** Everything Gloups ever wrote, for an account being erased. */
export const forgetAllMealsInHealth = async (): Promise<void> => {
  const bridge = getHealthBridge();
  written.clear();

  try {
    if (!bridge || !(await bridge.isAvailable())) {
      return;
    }

    await bridge.forgetAllMeals();
  } catch {
    // Not granted, or nothing there: nothing to undo.
  }
};

/**
 * Best effort too. The reading comes back on the next sync under the same
 * instant, where the server keeps the typed value rather than adding a second.
 */
export const pushWeightToHealth = async (
  target: HealthBridge | null,
  reading: WeightReading
): Promise<boolean> => {
  const bridge = await writesWanted(target, "writeWeights");

  if (!bridge) {
    return false;
  }

  try {
    await bridge.writeWeight(reading);

    return true;
  } catch {
    return false;
  }
};
