import {
  calculateMovement,
  healthDayBounds,
} from "@companion/domain/apple-health-movement";
import type {
  Bounds,
  HealthDay,
  MovementSample,
} from "@companion/domain/apple-health-movement";
import type { HealthObservation } from "@companion/domain/apple-health-observation";
import { sleepForDate } from "@companion/domain/apple-health-sleep";
import type { SleepSample } from "@companion/domain/apple-health-sleep";
import type { WorkoutSample } from "@companion/domain/apple-health-workouts";
import { visibleDay } from "@companion/domain/companion";
import type { CompanionSettings, StoredDay } from "@companion/domain/companion";
import { summarizeMeals } from "@companion/domain/meal";
import type { Meal } from "@companion/domain/meal";

const dayMilliseconds = 24 * 60 * 60 * 1000;

export type Imported<Sample extends HealthObservation> = Readonly<{
  sample: Sample;
  importedAt: string | null;
}>;

export interface DailyHealthInputs {
  readonly movement: readonly Imported<MovementSample>[];
  readonly sleep: readonly Imported<SleepSample>[];
  readonly workouts: readonly Imported<WorkoutSample>[];
  readonly workoutsTruncated: boolean;
}

export interface ReadableDailyInputs {
  readonly kind: "readable";
  readonly settings: CompanionSettings;
  readonly day: StoredDay;
  readonly meals: readonly Meal[];
  readonly health: DailyHealthInputs | null;
}

export type DailyInputs =
  | { readonly kind: "storage_required"; readonly settingsRevision: number }
  | ReadableDailyInputs;

export interface DailyWindow {
  readonly selection: HealthDay;
  readonly movementBounds: Bounds;
  readonly sleepBounds: Bounds;
  readonly appleHealthEnabled: boolean;
}

export const dailyWindow = (
  selection: HealthDay,
  appleHealthEnabled: boolean
): DailyWindow => {
  const midnight = Date.parse(`${selection.date}T00:00:00Z`);

  return {
    appleHealthEnabled,
    movementBounds: healthDayBounds(selection),
    selection,
    sleepBounds: {
      end: midnight + 2 * dayMilliseconds,
      start: midnight - 2 * dayMilliseconds,
    },
  };
};

type Freshness =
  | { readonly state: "unknown" }
  | { readonly state: "fresh" | "stale"; readonly importedAt: string };

const freshness = (
  records: readonly Imported<HealthObservation>[],
  now: Date
): Freshness => {
  let latest: string | null = null;

  for (const { importedAt } of records) {
    if (importedAt !== null && (latest === null || importedAt > latest)) {
      latest = importedAt;
    }
  }

  if (latest === null) {
    return { state: "unknown" };
  }

  return {
    importedAt: latest,
    state:
      now.getTime() - Date.parse(latest) > dayMilliseconds ? "stale" : "fresh",
  };
};

const ordered = <Sample extends HealthObservation>(
  records: readonly Imported<Sample>[]
) =>
  records.toSorted((left, right) =>
    left.sample.id.localeCompare(right.sample.id)
  );

const coverage = (
  present: boolean,
  partial: boolean
): "missing" | "partial" | "complete" => {
  if (!present) {
    return "missing";
  }

  return partial ? "partial" : "complete";
};

const movementReading = (
  records: readonly Imported<MovementSample>[],
  result: ReturnType<typeof calculateMovement>["steps"],
  inProgress: boolean,
  now: Date
) => {
  const evidence = records.map((record) => ({
    ...record,
    conflict: result.conflicts.has(record.sample.id),
    creditedMilliseconds: result.credited.get(record.sample.id) ?? 0,
  }));

  return {
    coverage: coverage(result.measurement !== null, inProgress),
    evidence,
    freshness: freshness(
      evidence.filter(({ creditedMilliseconds }) => creditedMilliseconds > 0),
      now
    ),
    value: result.measurement?.value ?? null,
  } as const;
};

const healthContext = (
  health: DailyHealthInputs,
  window: DailyWindow,
  now: Date
) => {
  const { date, timeZone } = window.selection;
  const sleepInputs = ordered(health.sleep);

  const { conflicting, evidence, night } = sleepForDate(
    sleepInputs.map(({ sample }) => sample),
    date,
    timeZone
  );

  const sleepById = new Map(
    sleepInputs.map(({ sample, importedAt }) => [sample.id, importedAt])
  );

  const sleepEvidence = evidence.map((record) => ({
    ...record,
    importedAt: sleepById.get(record.sample.id) ?? null,
  }));

  const movement = ordered(health.movement);

  const totals = calculateMovement(
    movement.map(({ sample }) => sample),
    window.movementBounds,
    now
  );

  return {
    movement: {
      activeEnergy: movementReading(
        movement.filter(({ sample }) => sample.kind === "active_energy"),
        totals.activeEnergy,
        totals.incomplete,
        now
      ),
      exercise: movementReading(
        movement.filter(({ sample }) => sample.kind === "exercise"),
        totals.exercise,
        totals.incomplete,
        now
      ),
      steps: movementReading(
        movement.filter(({ sample }) => sample.kind === "steps"),
        totals.steps,
        totals.incomplete,
        now
      ),
    },
    sleep: {
      conflicting,
      coverage: coverage(
        night !== null,
        night?.asleepSeconds === null || night?.inBedSeconds === null
      ),
      evidence: sleepEvidence,
      freshness: freshness(
        sleepEvidence.filter(({ contributed }) => contributed),
        now
      ),
      night,
    },
    state: "available" as const,
    workouts: {
      coverage: coverage(
        health.workouts.length > 0,
        health.workoutsTruncated || totals.incomplete
      ),
      freshness: freshness(health.workouts, now),
      records: health.workouts,
      truncated: health.workoutsTruncated,
    },
  };
};

const revision = async (
  parts: readonly (string | number | boolean | readonly object[] | null)[]
) => {
  const bytes = new TextEncoder().encode(
    JSON.stringify(["daily-v1", ...parts])
  );

  const digest = await crypto.subtle.digest("SHA-256", bytes);

  return Buffer.from(digest).toString("hex");
};

export const projectRecordedDay = async (
  inputs: ReadableDailyInputs,
  window: DailyWindow,
  now: Date
) => {
  const { date, timeZone } = window.selection;

  const health =
    inputs.health === null
      ? { state: "unavailable" as const }
      : healthContext(inputs.health, window, now);

  const sources =
    health.state === "unavailable"
      ? []
      : [
          ...health.sleep.evidence,
          ...health.movement.steps.evidence,
          ...health.movement.activeEnergy.evidence,
          ...health.movement.exercise.evidence,
          ...health.workouts.records,
        ];

  return {
    checkIn: visibleDay(inputs.settings, inputs.day),
    date,
    health,
    mealDay: summarizeMeals(date, inputs.meals),
    revision: await revision([
      date,
      timeZone,
      inputs.settings.revision,
      inputs.day.revision,
      health.state,
      health.state === "available" && health.workouts.truncated,
      inputs.meals.map(({ id, revision: mealRevision }) => [id, mealRevision]),
      sources,
    ]),
    state: "ready" as const,
    timeZone,
  };
};

export const projectDaily = async (
  inputs: DailyInputs,
  window: DailyWindow,
  now: Date
) => {
  if (inputs.kind === "readable") {
    return projectRecordedDay(inputs, window, now);
  }

  const { date, timeZone } = window.selection;

  return {
    date,
    revision: await revision([
      date,
      timeZone,
      "restricted",
      inputs.settingsRevision,
    ]),
    state: "storage_required" as const,
    timeZone,
  };
};

export type DailyContext = Awaited<ReturnType<typeof projectDaily>>;
