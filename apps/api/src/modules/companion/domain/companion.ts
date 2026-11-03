import type { CheckInObservationTime } from "@companion/domain/check-in-observation-time";

export type WellnessFocus =
  | "sleep_consistency"
  | "everyday_movement"
  | "understanding_meals";

export interface HealthRecordStorageDecision {
  readonly purpose: "health_record_storage";
  readonly wordingVersion: "health-storage-v1";
  readonly granted: boolean;
  readonly decidedAt: string;
}

export interface CompanionSettings {
  readonly revision: number;
  readonly focus: WellnessFocus | null;
  readonly storage: HealthRecordStorageDecision | null;
}

export type ConfiguredSettings = Omit<CompanionSettings, "storage"> & {
  readonly storage: HealthRecordStorageDecision;
};

export interface SettingsChange {
  readonly expectedSettingsRevision: number;
  readonly focus: WellnessFocus | null;
  readonly storage: {
    readonly wordingVersion: "health-storage-v1";
    readonly granted: boolean;
  };
}

export type CheckInRating = 1 | 2 | 3 | 4 | 5;

export interface CheckIn {
  readonly energy: CheckInRating;
  readonly mood: CheckInRating;
  readonly note?: string;
  readonly observationTime: CheckInObservationTime;
  readonly recordedAt: string;
  readonly updatedAt: string;
}

export interface CreateCheckIn {
  readonly kind: "create_check_in";
  readonly expectedSettingsRevision: number;
  readonly expectedDayRevision: number;
  readonly observationTime: CheckInObservationTime;
  readonly energy: CheckInRating;
  readonly mood: CheckInRating;
  readonly note?: string;
}

export interface EditCheckIn {
  readonly kind: "edit_check_in";
  readonly expectedSettingsRevision: number;
  readonly expectedDayRevision: number;
  readonly energy: CheckInRating;
  readonly mood: CheckInRating;
  readonly note?: string;
}

export interface RemoveCheckIn {
  readonly kind: "delete_check_in";
  readonly expectedDayRevision: number;
}

export type CheckInChange = CreateCheckIn | EditCheckIn | RemoveCheckIn;

export interface RecordedDay {
  readonly kind: "recorded";
  readonly date: string;
  readonly revision: number;
  readonly checkIn: CheckIn;
}

export interface RemovedDay {
  readonly kind: "removed";
  readonly date: string;
  readonly revision: number;
}

export type PersistedDay = RecordedDay | RemovedDay;

export type StoredDay =
  | { readonly kind: "unseen"; readonly date: string; readonly revision: 0 }
  | PersistedDay;

export type CompanionDay =
  | {
      readonly date: string;
      readonly revision: number;
      readonly state: "empty";
    }
  | {
      readonly date: string;
      readonly revision: number;
      readonly state: "restricted";
      readonly retained: boolean;
    }
  | {
      readonly date: string;
      readonly revision: number;
      readonly state: "recorded";
      readonly checkIn: Omit<CheckIn, "observationTime"> &
        Pick<CheckInObservationTime, "observedAt" | "timeZone">;
    };

export const visibleDay = (
  settings: CompanionSettings,
  day: StoredDay
): CompanionDay => {
  if (!settings.storage?.granted) {
    return {
      date: day.date,
      retained: day.kind === "recorded",
      revision: day.revision,
      state: "restricted",
    };
  }

  if (day.kind !== "recorded") {
    return { date: day.date, revision: day.revision, state: "empty" };
  }

  const { observationTime, ...checkIn } = day.checkIn;

  return {
    checkIn: {
      ...checkIn,
      observedAt: observationTime.observedAt,
      timeZone: observationTime.timeZone,
    },
    date: day.date,
    revision: day.revision,
    state: "recorded",
  };
};

export const initialSettings: CompanionSettings = {
  focus: null,
  revision: 0,
  storage: null,
};
