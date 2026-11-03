import type {
  CheckIn,
  CompanionSettings,
  ConfiguredSettings,
  CreateCheckInCommand,
  DayCommand,
  DeleteCheckInCommand,
  EditCheckInCommand,
  RecordedDay,
  RemovedDay,
  SettingsCommand,
  StoredDay,
} from "@companion/companion";
import { CompanionError } from "@companion/companion-error";

type RecordCommand = CreateCheckInCommand | EditCheckInCommand;

type Observation = Pick<CheckIn, "observedAt" | "recordedAt" | "timeZone">;

const requireRevision = (current: number, expected: number) => {
  if (current !== expected) {
    throw new CompanionError("REVISION_CONFLICT");
  }
};

export const changeSettings = (
  current: CompanionSettings,
  input: SettingsCommand,
  now: Date
): ConfiguredSettings => {
  requireRevision(current.revision, input.expectedSettingsRevision);

  return {
    focus: input.focus,
    revision: current.revision + 1,
    storage: {
      decidedAt: now.toISOString(),
      granted: input.storage.granted,
      purpose: "health_record_storage",
      wordingVersion: input.storage.wordingVersion,
    },
  };
};

export const requireDayChangePermission = (
  settings: CompanionSettings,
  input: DayCommand
) => {
  if (input.kind === "delete_check_in") {
    return;
  }

  requireRevision(settings.revision, input.expectedSettingsRevision);

  if (!settings.storage?.granted) {
    throw new CompanionError("STORAGE_REQUIRED");
  }
};

const observationFor = (
  day: StoredDay,
  input: RecordCommand,
  timestamp: string
): Observation => {
  if (input.kind === "create_check_in" && day.kind !== "recorded") {
    return {
      observedAt: new Date(input.observedAt).toISOString(),
      recordedAt: timestamp,
      timeZone: input.timeZone,
    };
  }

  if (input.kind === "edit_check_in" && day.kind === "recorded") {
    const { observedAt, recordedAt, timeZone } = day.checkIn;

    return { observedAt, recordedAt, timeZone };
  }

  throw new CompanionError("REVISION_CONFLICT");
};

export const recordCheckIn = (
  day: StoredDay,
  input: RecordCommand,
  now: Date
): RecordedDay => {
  requireRevision(day.revision, input.expectedDayRevision);
  const timestamp = now.toISOString();

  const checkIn = {
    ...observationFor(day, input, timestamp),
    energy: input.energy,
    mood: input.mood,
    updatedAt: timestamp,
  };

  return {
    checkIn:
      input.note === undefined ? checkIn : { ...checkIn, note: input.note },
    date: day.date,
    kind: "recorded",
    revision: day.revision + 1,
  };
};

export const removeCheckIn = (
  day: StoredDay,
  input: DeleteCheckInCommand
): RemovedDay => {
  requireRevision(day.revision, input.expectedDayRevision);

  if (day.kind === "unseen") {
    throw new CompanionError("NOT_FOUND");
  }

  return day.kind === "removed"
    ? day
    : { date: day.date, kind: "removed", revision: day.revision + 1 };
};
