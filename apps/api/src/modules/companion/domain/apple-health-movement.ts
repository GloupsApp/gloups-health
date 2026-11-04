import { healthImportWindowMs } from "@companion/domain/apple-health-observation";
import type {
  HealthObservation,
  HealthSource,
} from "@companion/domain/apple-health-observation";
import type { WorkoutSample } from "@companion/domain/apple-health-workouts";

type MovementMeasurement =
  | { readonly kind: "steps"; readonly unit: "count" }
  | { readonly kind: "active_energy"; readonly unit: "kcal" }
  | { readonly kind: "exercise"; readonly unit: "minutes" };

export type MovementSample = HealthObservation &
  MovementMeasurement & { readonly value: number };

export interface HealthDay {
  readonly date: string;
  readonly timeZone: string;
}

export interface Bounds {
  readonly start: number;
  readonly end: number;
}

interface MovementTotal {
  readonly sources: HealthSource[];
  readonly value: number;
}

interface ActiveSample {
  readonly sample: MovementSample;
  readonly duration: number;
}

interface Boundary {
  readonly time: number;
  readonly type: "start" | "end";
  readonly record: ActiveSample;
}

export const healthDayBounds = ({ date, timeZone }: HealthDay): Bounds => {
  const day = Temporal.PlainDate.from(date);
  const start = day.toZonedDateTime(timeZone);
  const end = day.add({ days: 1 }).toZonedDateTime(timeZone);

  return { end: end.epochMilliseconds, start: start.epochMilliseconds };
};

const sourceKey = ({ id, productType }: HealthSource) =>
  JSON.stringify([id, productType]);

const watchFirst = ({ productType }: HealthSource) =>
  productType?.startsWith("Watch") ? 0 : 1;

const compare = (left: ActiveSample, right: ActiveSample) =>
  watchFirst(left.sample.source) - watchFirst(right.sample.source) ||
  sourceKey(left.sample.source).localeCompare(sourceKey(right.sample.source)) ||
  left.duration - right.duration ||
  left.sample.id.localeCompare(right.sample.id);

const sampleBoundaries = (
  samples: MovementSample[],
  bounds: Bounds
): Boundary[] =>
  samples
    .flatMap<Boundary>((sample) => {
      const start = Date.parse(sample.startsAt);
      const end = Date.parse(sample.endsAt);
      const first = Math.max(start, bounds.start);
      const last = Math.min(end, bounds.end);

      if (last <= first) {
        return [];
      }

      const record = { duration: end - start, sample };

      return [
        { record, time: first, type: "start" },
        { record, time: last, type: "end" },
      ];
    })
    .toSorted((left, right) => left.time - right.time);

const selectSample = (active: ReadonlySet<ActiveSample>) => {
  let selected: ActiveSample | undefined;

  for (const candidate of active) {
    if (selected === undefined || compare(candidate, selected) < 0) {
      selected = candidate;
    }
  }

  return selected;
};

interface MovementCalculation {
  readonly measurement: MovementTotal | null;
  readonly credited: ReadonlyMap<string, number>;
  readonly conflicts: ReadonlySet<string>;
}

const total = (
  samples: MovementSample[],
  bounds: Bounds
): MovementCalculation => {
  const boundaries = sampleBoundaries(samples, bounds);
  const active = new Set<ActiveSample>();
  const sources = new Map<string, HealthSource>();
  const credited = new Map<string, number>();
  const conflicts = new Set<string>();
  let previous = bounds.start;
  let value = 0;

  for (const boundary of boundaries) {
    if (boundary.time > previous) {
      const best = selectSample(active);

      if (best) {
        const elapsed = boundary.time - previous;
        const winner = best.sample;
        const source = sourceKey(winner.source);

        value += winner.value * (elapsed / best.duration);
        sources.set(source, winner.source);
        credited.set(winner.id, (credited.get(winner.id) ?? 0) + elapsed);

        for (const contender of active) {
          if (sourceKey(contender.sample.source) !== source) {
            conflicts.add(contender.sample.id);
            conflicts.add(winner.id);
          }
        }
      }

      previous = boundary.time;
    }

    if (boundary.type === "start") {
      active.add(boundary.record);
    } else {
      active.delete(boundary.record);
    }
  }

  return {
    conflicts,
    credited,
    measurement:
      sources.size === 0 ? null : { sources: [...sources.values()], value },
  };
};

export const calculateMovement = (
  samples: readonly MovementSample[],
  bounds: Bounds,
  now: Date
) => ({
  activeEnergy: total(
    samples.filter(({ kind }) => kind === "active_energy"),
    bounds
  ),
  exercise: total(
    samples.filter(({ kind }) => kind === "exercise"),
    bounds
  ),
  incomplete: now.getTime() >= bounds.start && now.getTime() < bounds.end,
  steps: total(
    samples.filter(({ kind }) => kind === "steps"),
    bounds
  ),
});

export const summarizeMovement = (
  samples: readonly MovementSample[],
  bounds: Bounds,
  now: Date
) => {
  const { activeEnergy, exercise, incomplete, steps } = calculateMovement(
    samples,
    bounds,
    now
  );

  return {
    activeEnergy: activeEnergy.measurement,
    exercise: exercise.measurement,
    incomplete,
    steps: steps.measurement,
  };
};

export interface MovementSnapshot {
  readonly lastImportedAt: string | null;
  readonly sourceRevision: string | null;
  readonly samples: readonly MovementSample[];
  readonly workouts: WorkoutSample[];
  readonly workoutsImportedAt: string | null;
}

export type MovementView =
  | { readonly state: "storage_required" }
  | (HealthDay &
      ReturnType<typeof summarizeMovement> & {
        readonly importWindow: {
          readonly startsAt: string;
          readonly endsAt: string;
        } | null;
        readonly lastImportedAt: string | null;
        readonly sourceRevision: string | null;
        readonly settingsRevision: number;
        readonly state: "ready";
        readonly workouts: WorkoutSample[];
        readonly workoutsImportedAt: string | null;
      });

export const movementImportWindow = (
  bounds: Bounds,
  now: Date
): Bounds | null => {
  const start = Math.max(bounds.start, now.getTime() - healthImportWindowMs);
  const end = Math.min(bounds.end, now.getTime());

  return end > start ? { end, start } : null;
};

export const movementView = (
  day: HealthDay,
  bounds: Bounds,
  now: Date,
  settingsRevision: number,
  snapshot: MovementSnapshot
): MovementView => {
  const window = movementImportWindow(bounds, now);

  return {
    ...day,
    ...summarizeMovement(snapshot.samples, bounds, now),
    importWindow:
      window === null
        ? null
        : {
            endsAt: new Date(window.end).toISOString(),
            startsAt: new Date(window.start).toISOString(),
          },
    lastImportedAt: snapshot.lastImportedAt,
    settingsRevision,
    sourceRevision: snapshot.sourceRevision,
    state: "ready",
    workouts: snapshot.workouts,
    workoutsImportedAt: snapshot.workoutsImportedAt,
  };
};
