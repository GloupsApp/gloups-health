import type {
  CheckIn,
  CheckInChange,
  CompanionSettings,
  ConfiguredSettings,
  CreateCheckIn,
  EditCheckIn,
  RecordedDay,
  RemoveCheckIn,
  RemovedDay,
  SettingsChange,
  StoredDay,
} from "@companion/domain/companion";
import { CompanionError } from "@companion/domain/companion-error";

type RecordCheckIn = CreateCheckIn | EditCheckIn;

type Recording = Pick<CheckIn, "observationTime" | "recordedAt">;

const requireRevision = (current: number, expected: number) => {
  if (current !== expected) {
    throw new CompanionError("REVISION_CONFLICT");
  }
};

export const changeSettings = (
  current: CompanionSettings,
  input: SettingsChange,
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

export const requireStoragePermission = (
  settings: CompanionSettings,
  expectedSettingsRevision: number
) => {
  requireRevision(settings.revision, expectedSettingsRevision);

  if (!settings.storage?.granted) {
    throw new CompanionError("STORAGE_REQUIRED");
  }
};

export const requireDayChangePermission = (
  settings: CompanionSettings,
  input: CheckInChange
) => {
  if (input.kind === "delete_check_in") {
    return;
  }

  requireStoragePermission(settings, input.expectedSettingsRevision);
};

const recordingFor = (
  day: StoredDay,
  input: RecordCheckIn,
  timestamp: string
): Recording => {
  if (
    input.kind === "create_check_in" &&
    day.kind !== "recorded" &&
    input.observationTime.calendarDate === day.date
  ) {
    return {
      observationTime: input.observationTime,
      recordedAt: timestamp,
    };
  }

  if (input.kind === "edit_check_in" && day.kind === "recorded") {
    const { observationTime, recordedAt } = day.checkIn;

    return { observationTime, recordedAt };
  }

  throw new CompanionError("REVISION_CONFLICT");
};

export const recordCheckIn = (
  day: StoredDay,
  input: RecordCheckIn,
  now: Date
): RecordedDay => {
  requireRevision(day.revision, input.expectedDayRevision);
  const timestamp = now.toISOString();

  const checkIn = {
    ...recordingFor(day, input, timestamp),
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
  input: RemoveCheckIn
): RemovedDay => {
  requireRevision(day.revision, input.expectedDayRevision);

  if (day.kind === "unseen") {
    throw new CompanionError("NOT_FOUND");
  }

  return day.kind === "removed"
    ? day
    : { date: day.date, kind: "removed", revision: day.revision + 1 };
};
