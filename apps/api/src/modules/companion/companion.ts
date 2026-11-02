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

export interface CommandReceipt {
  readonly requestId: string;
  readonly kind: "settings";
  readonly digest: string;
  readonly revision: number;
}

export interface CommandResult {
  readonly requestId: string;
  readonly appliedRevision: number;
  readonly settings: CompanionSettings;
}

export interface CompanionDayView {
  readonly settings: CompanionSettings;
  readonly day: {
    readonly date: string;
    readonly revision: number;
    readonly state: "empty" | "restricted";
  };
}

export const initialSettings: CompanionSettings = {
  focus: null,
  revision: 0,
  storage: null,
};
