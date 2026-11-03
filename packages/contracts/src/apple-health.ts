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

export const appleHealthSleepSampleSchema = z
  .strictObject({
    endsAt: instant,
    id: z.uuid(),
    recordedAt: instant.nullable(),
    source: appleHealthSourceSchema,
    stage: appleHealthSleepStageSchema,
    startsAt: instant,
    timeZone: appleHealthTimeZoneSchema.nullable(),
  })
  .refine(({ startsAt, endsAt }) => Date.parse(endsAt) > Date.parse(startsAt));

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
