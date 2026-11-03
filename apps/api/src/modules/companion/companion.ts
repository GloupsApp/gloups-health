export type WellnessFocus =
  | "sleep_consistency"
  | "everyday_movement"
  | "understanding_meals";

export interface StorageDecision {
  readonly purpose: "health_record_storage";
  readonly wordingVersion: "health-storage-v1";
  readonly granted: boolean;
  readonly decidedAt: string;
}

export interface CompanionSettings {
  readonly revision: number;
  readonly focus: WellnessFocus | null;
  readonly storage: StorageDecision | null;
}

export type ConfiguredSettings = Omit<CompanionSettings, "storage"> & {
  readonly storage: StorageDecision;
};

export interface SettingsCommand {
  readonly kind: "settings";
  readonly requestId: string;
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
  readonly observedAt: string;
  readonly timeZone: string;
  readonly recordedAt: string;
  readonly updatedAt: string;
}

export interface CreateCheckInCommand {
  readonly kind: "create_check_in";
  readonly requestId: string;
  readonly expectedSettingsRevision: number;
  readonly expectedDayRevision: number;
  readonly calendarDate: string;
  readonly timeZone: string;
  readonly observedAt: string;
  readonly energy: CheckInRating;
  readonly mood: CheckInRating;
  readonly note?: string;
}

export interface EditCheckInCommand {
  readonly kind: "edit_check_in";
  readonly requestId: string;
  readonly expectedSettingsRevision: number;
  readonly expectedDayRevision: number;
  readonly calendarDate: string;
  readonly energy: CheckInRating;
  readonly mood: CheckInRating;
  readonly note?: string;
}

export interface DeleteCheckInCommand {
  readonly kind: "delete_check_in";
  readonly requestId: string;
  readonly expectedDayRevision: number;
  readonly calendarDate: string;
}

export type DayCommand =
  | CreateCheckInCommand
  | EditCheckInCommand
  | DeleteCheckInCommand;

export type CompanionCommand = SettingsCommand | DayCommand;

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
      readonly checkIn: CheckIn;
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

  return day.kind === "recorded"
    ? {
        checkIn: day.checkIn,
        date: day.date,
        revision: day.revision,
        state: "recorded",
      }
    : { date: day.date, revision: day.revision, state: "empty" };
};

export type CommandReceipt = {
  readonly requestId: string;
  readonly digest: string;
  readonly revision: number;
} & (
  | { readonly kind: "settings" }
  | {
      readonly kind: "create_check_in" | "edit_check_in" | "delete_check_in";
      readonly date: string;
    }
);

export interface SettingsCommandResult {
  readonly requestId: string;
  readonly appliedRevision: number;
  readonly settings: CompanionSettings;
}

export type CommandResult =
  | SettingsCommandResult
  | (SettingsCommandResult & { readonly day: CompanionDay });

export interface CompanionDayView {
  readonly settings: CompanionSettings;
  readonly day: CompanionDay;
}

export const initialSettings: CompanionSettings = {
  focus: null,
  revision: 0,
  storage: null,
};
