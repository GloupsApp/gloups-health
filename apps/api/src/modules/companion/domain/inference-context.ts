import type { HealthDay } from "@companion/domain/apple-health-movement";
import {
  dailyWindow,
  projectRecordedDay,
} from "@companion/domain/daily-context";
import type {
  DailyWindow,
  ReadableDailyInputs,
} from "@companion/domain/daily-context";

const contextDays = 3;
const referencesPerFact = 4;

type Daily = Awaited<ReturnType<typeof projectRecordedDay>>;

type Health = Extract<Daily["health"], { state: "available" }>;

type Coverage = "missing" | "partial" | "complete";

type Freshness = "fresh" | "stale" | "unknown" | "manual";

const factFormat = {
  active_energy: { basis: "derived", unit: "kcal" },
  asleep: { basis: "derived", unit: "seconds" },
  energy: { basis: "observation", unit: "rating_out_of_five" },
  exercise: { basis: "derived", unit: "minutes" },
  in_bed: { basis: "derived", unit: "seconds" },
  meal_energy: { basis: "derived", unit: "kcal" },
  meals: { basis: "derived", unit: "count" },
  mood: { basis: "observation", unit: "rating_out_of_five" },
  steps: { basis: "derived", unit: "steps" },
  workouts: { basis: "derived", unit: "count" },
} as const;

interface Source {
  readonly measurement: {
    readonly value: number;
    readonly unit: "steps" | "kcal" | "minutes" | "seconds";
  } | null;
  readonly source: string;
  readonly observedFrom: string;
  readonly observedTo: string | null;
  readonly timeZone: string | null;
  readonly recordedAt: string | null;
  readonly importedAt: string | null;
}

interface Fact {
  readonly kind: keyof typeof factFormat;
  readonly value: number | null;
  readonly coverage: Coverage;
  readonly freshness: Freshness;
  readonly conflicting: boolean;
}

export type InferenceInputs =
  | { readonly state: "permission_required" | "storage_required" }
  | {
      readonly state: "allowed";
      readonly permissionGeneration: number;
      readonly days: readonly {
        readonly window: DailyWindow;
        readonly inputs: ReadableDailyInputs;
      }[];
    };

export const inferenceWindows = (
  { date, timeZone }: HealthDay,
  appleHealthEnabled: boolean
) => {
  const end = Temporal.PlainDate.from(date);

  return Array.from({ length: contextDays }, (_, offset) =>
    dailyWindow(
      { date: end.subtract({ days: offset }).toString(), timeZone },
      appleHealthEnabled
    )
  );
};

const importedSource = (
  {
    importedAt,
    sample,
  }: {
    importedAt: string | null;
    sample: {
      source: { name: string };
      startsAt: string;
      endsAt: string;
      timeZone: string | null;
      recordedAt: string | null;
    };
  },
  measurement: Source["measurement"]
): Source => ({
  importedAt,
  measurement,
  observedFrom: sample.startsAt,
  observedTo: sample.endsAt,
  recordedAt: sample.recordedAt,
  source: sample.source.name,
  timeZone: sample.timeZone,
});

const manualSource = (
  observedFrom: string,
  recordedAt: string,
  timeZone: string
): Source => ({
  importedAt: null,
  measurement: null,
  observedFrom,
  observedTo: null,
  recordedAt,
  source: "Manual",
  timeZone,
});

const contextFact = (
  date: string,
  fact: Fact,
  sources: readonly Source[],
  sourceTruncated = false
) => ({
  ...fact,
  ...factFormat[fact.kind],
  sources: sources.slice(0, referencesPerFact).map((source, index) => ({
    ...source,
    reference: `${date}:${fact.kind}:${index + 1}`,
  })),
  truncated: sourceTruncated || sources.length > referencesPerFact,
});

const movementFact = (
  date: string,
  kind: "steps" | "active_energy" | "exercise",
  reading: Health["movement"]["steps"]
) =>
  contextFact(
    date,
    {
      conflicting: reading.evidence.some(({ conflict }) => conflict),
      coverage: reading.coverage,
      freshness: reading.freshness.state,
      kind,
      value: reading.value,
    },
    reading.evidence
      .filter(({ creditedMilliseconds }) => creditedMilliseconds > 0)
      .map((record) =>
        importedSource(record, {
          unit: factFormat[kind].unit,
          value: record.sample.value,
        })
      )
  );

const intervalSource = (record: Parameters<typeof importedSource>[0]) =>
  importedSource(record, {
    unit: "seconds",
    value:
      (Date.parse(record.sample.endsAt) - Date.parse(record.sample.startsAt)) /
      1000,
  });

const healthFacts = (date: string, health: Health) => {
  const { movement, sleep, workouts } = health;

  const sleepFact = (kind: "asleep" | "in_bed", value: number | null) =>
    contextFact(
      date,
      {
        conflicting: sleep.conflicting,
        coverage: sleep.coverage,
        freshness: sleep.freshness.state,
        kind,
        value,
      },
      sleep.evidence
        .filter(
          ({ contributed, sample }) =>
            contributed && (sample.stage === "in_bed") === (kind === "in_bed")
        )
        .map(intervalSource)
    );

  return [
    sleepFact("asleep", sleep.night?.asleepSeconds ?? null),
    sleepFact("in_bed", sleep.night?.inBedSeconds ?? null),
    movementFact(date, "steps", movement.steps),
    movementFact(date, "active_energy", movement.activeEnergy),
    movementFact(date, "exercise", movement.exercise),
    contextFact(
      date,
      {
        conflicting: false,
        coverage: workouts.coverage,
        freshness: workouts.freshness.state,
        kind: "workouts",
        value: workouts.records.length === 0 ? null : workouts.records.length,
      },
      workouts.records.map(intervalSource),
      workouts.truncated
    ),
  ];
};

const manualFacts = ({ checkIn, date, mealDay }: Daily) => {
  const observation = checkIn.state === "recorded" ? checkIn.checkIn : null;

  const checkInSource =
    observation === null
      ? []
      : [
          manualSource(
            observation.observedAt,
            observation.recordedAt,
            observation.timeZone
          ),
        ];

  const rating = (kind: "energy" | "mood") =>
    contextFact(
      date,
      {
        conflicting: false,
        coverage: observation === null ? "missing" : "complete",
        freshness: "manual",
        kind,
        value: observation?.[kind] ?? null,
      },
      checkInSource
    );

  const meals = mealDay.meals.map((meal) =>
    manualSource(meal.consumedAt, meal.recordedAt, meal.timeZone)
  );

  const energy = mealDay.nutrition?.totals.energyKcal;

  const energyMeals = new Set(
    mealDay.nutrition?.contributions
      .filter(({ values }) => values.energyKcal !== null)
      .map(({ mealId }) => mealId)
  );

  return [
    contextFact(
      date,
      {
        conflicting: false,
        coverage: meals.length === 0 ? "missing" : "complete",
        freshness: "manual",
        kind: "meals",
        value: meals.length === 0 ? null : meals.length,
      },
      meals
    ),
    contextFact(
      date,
      {
        conflicting: false,
        coverage: energy?.state ?? "missing",
        freshness: "manual",
        kind: "meal_energy",
        value: energy?.value ?? null,
      },
      mealDay.meals
        .filter(({ id }) => energyMeals.has(id))
        .map((meal) =>
          manualSource(meal.consumedAt, meal.recordedAt, meal.timeZone)
        )
    ),
    rating("energy"),
    rating("mood"),
  ];
};

const contextDay = async (
  day: { window: DailyWindow; inputs: ReadableDailyInputs },
  now: Date
) => {
  const daily = await projectRecordedDay(day.inputs, day.window, now);
  const { date, health, revision } = daily;

  return {
    date,
    facts: [
      ...manualFacts(daily),
      ...(health.state === "available" ? healthFacts(date, health) : []),
    ],
    health: health.state,
    revision,
  };
};

const contextRevision = async (
  selection: HealthDay,
  permissionGeneration: number,
  days: readonly Awaited<ReturnType<typeof contextDay>>[]
) => {
  const input = new TextEncoder().encode(
    JSON.stringify([
      "inference-context-v1",
      selection.date,
      selection.timeZone,
      permissionGeneration,
      days,
    ])
  );

  return Buffer.from(await crypto.subtle.digest("SHA-256", input)).toString(
    "hex"
  );
};

export const projectInferenceContext = async (
  { date, timeZone }: HealthDay,
  inputs: InferenceInputs,
  now: Date
) => {
  if (inputs.state !== "allowed") {
    return { date, state: inputs.state, timeZone };
  }

  const { permissionGeneration } = inputs;

  const days = await Promise.all(
    inputs.days.map((day) => contextDay(day, now))
  );

  return {
    date,
    days,
    permissionGeneration,
    revision: await contextRevision(
      { date, timeZone },
      permissionGeneration,
      days
    ),
    state: "ready" as const,
    timeZone,
  };
};

export type InferenceContext = Awaited<
  ReturnType<typeof projectInferenceContext>
>;
