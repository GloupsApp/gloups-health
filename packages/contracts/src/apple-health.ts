import { z } from "zod";

const instant = z.iso.datetime();

export const appleHealthTimeZoneSchema = z
  .string()
  .min(1)
  .max(100)
  .refine((value) => {
    try {
      return (
        !/^[+-]/u.test(value) &&
        Boolean(new Intl.DateTimeFormat("en", { timeZone: value }))
      );
    } catch {
      return false;
    }
  });

const appleHealthSourceSchema = z.strictObject({
  id: z.string().min(1).max(255),
  name: z.string().min(1).max(255),
  productType: z.string().min(1).max(100).nullable(),
});

const appleHealthSleepStageSchema = z.enum([
  "in_bed",
  "awake",
  "asleep",
  "core",
  "deep",
  "rem",
  "unknown",
]);

const observation = {
  endsAt: instant,
  id: z.uuid(),
  recordedAt: instant.nullable(),
  source: appleHealthSourceSchema,
  startsAt: instant,
  timeZone: appleHealthTimeZoneSchema.nullable(),
};

const hasDuration = ({
  startsAt,
  endsAt,
}: {
  startsAt: string;
  endsAt: string;
}) => Date.parse(endsAt) > Date.parse(startsAt);

export const appleHealthSleepSampleSchema = z
  .strictObject({
    ...observation,
    stage: appleHealthSleepStageSchema,
  })
  .refine(hasDuration);

export const appleHealthSleepSamplesSchema = z
  .array(appleHealthSleepSampleSchema)
  .max(1200);

export const appleHealthSleepImportSchema = z.strictObject({
  expectedSettingsRevision: z.number().int().nonnegative(),
  samples: appleHealthSleepSamplesSchema,
  timeZone: appleHealthTimeZoneSchema,
});

export const appleHealthSleepViewSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unavailable") }),
  z.strictObject({ state: z.literal("storage_required") }),
  z.strictObject({
    lastImportedAt: instant.nullable(),
    night: z
      .strictObject({
        asleepSeconds: z.number().nonnegative().nullable(),
        date: z.iso.date(),
        inBedSeconds: z.number().nonnegative().nullable(),
        source: appleHealthSourceSchema,
        timeZone: appleHealthTimeZoneSchema,
      })
      .nullable(),
    settingsRevision: z.number().int().nonnegative(),
    state: z.literal("ready"),
  }),
]);

export type AppleHealthSleepImport = z.infer<
  typeof appleHealthSleepImportSchema
>;

export type AppleHealthSleepView = z.infer<typeof appleHealthSleepViewSchema>;

const movementObservation = { ...observation, value: z.number().nonnegative() };

export const appleHealthMovementSampleSchema = z
  .discriminatedUnion("kind", [
    z.strictObject({
      ...movementObservation,
      kind: z.literal("steps"),
      unit: z.literal("count"),
    }),
    z.strictObject({
      ...movementObservation,
      kind: z.literal("active_energy"),
      unit: z.literal("kcal"),
    }),
    z.strictObject({
      ...movementObservation,
      kind: z.literal("exercise"),
      unit: z.literal("minutes"),
    }),
  ])
  .refine(hasDuration);

export const appleHealthMovementSamplesSchema = z
  .array(appleHealthMovementSampleSchema)
  .max(4096);

export const appleHealthDaySchema = z.strictObject({
  date: z.iso.date(),
  timeZone: appleHealthTimeZoneSchema,
});

export const appleHealthMovementImportSchema = appleHealthDaySchema.extend({
  expectedSettingsRevision: z.number().int().nonnegative(),
  samples: appleHealthMovementSamplesSchema,
});

export const appleHealthWorkoutSampleSchema = z
  .strictObject({
    ...observation,
    activity: z.enum([
      "cycling",
      "hiking",
      "other",
      "running",
      "strength",
      "swimming",
      "walking",
      "yoga",
    ]),
    distanceMeters: z.number().nonnegative().nullable(),
    energyKcal: z.number().nonnegative().nullable(),
    originalType: z.number().int().nonnegative(),
  })
  .refine(hasDuration);

export const appleHealthWorkoutSamplesSchema = z
  .array(appleHealthWorkoutSampleSchema)
  .max(256);

export const appleHealthWorkoutImportSchema = appleHealthDaySchema.extend({
  expectedSettingsRevision: z.number().int().nonnegative(),
  samples: appleHealthWorkoutSamplesSchema,
});

export type AppleHealthWorkoutImport = z.infer<
  typeof appleHealthWorkoutImportSchema
>;

const movementTotal = z
  .strictObject({
    sources: z.array(appleHealthSourceSchema).min(1),
    value: z.number().nonnegative(),
  })
  .nullable();

export const appleHealthMovementViewSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unavailable") }),
  z.strictObject({ state: z.literal("storage_required") }),
  appleHealthDaySchema.extend({
    activeEnergy: movementTotal,
    exercise: movementTotal,
    importWindow: z
      .strictObject({ endsAt: instant, startsAt: instant })
      .nullable(),
    incomplete: z.boolean(),
    lastImportedAt: instant.nullable(),
    settingsRevision: z.number().int().nonnegative(),
    state: z.literal("ready"),
    steps: movementTotal,
    workouts: appleHealthWorkoutSamplesSchema,
    workoutsImportedAt: instant.nullable(),
  }),
]);

export type AppleHealthDay = z.infer<typeof appleHealthDaySchema>;

export type AppleHealthMovementImport = z.infer<
  typeof appleHealthMovementImportSchema
>;

export type AppleHealthMovementView = z.infer<
  typeof appleHealthMovementViewSchema
>;
