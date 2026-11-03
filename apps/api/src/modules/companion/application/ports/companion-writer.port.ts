import type { AccountOwner } from "@accounts/public";
import type { CommandReceipt } from "@companion/application/companion-command";
import type {
  Bounds,
  MovementSample,
  MovementSnapshot,
} from "@companion/domain/apple-health-movement";
import type {
  SleepSample,
  SleepSnapshot,
} from "@companion/domain/apple-health-sleep";
import type { WorkoutSample } from "@companion/domain/apple-health-workouts";
import type {
  CompanionSettings,
  ConfiguredSettings,
  HealthRecordStorageDecision,
  PersistedDay,
  StoredDay,
} from "@companion/domain/companion";

export interface CompanionMutation {
  importMovement: (
    samples: readonly MovementSample[],
    bounds: Bounds,
    now: Date
  ) => Promise<MovementSnapshot>;
  importWorkouts: (
    samples: readonly WorkoutSample[],
    bounds: Bounds,
    now: Date
  ) => Promise<MovementSnapshot>;
  importSleep: (
    samples: readonly SleepSample[],
    cutoff: Date,
    now: Date
  ) => Promise<SleepSnapshot>;
  settings: () => Promise<CompanionSettings>;
  day: (date: string) => Promise<StoredDay>;
  saveDay: (day: PersistedDay) => Promise<void>;
  receipt: (requestId: string) => Promise<CommandReceipt | null>;
  saveSettings: (settings: ConfiguredSettings) => Promise<void>;
  saveDecision: (input: {
    revision: number;
    decision: HealthRecordStorageDecision;
  }) => Promise<void>;
  saveReceipt: (receipt: CommandReceipt) => Promise<void>;
}

export abstract class CompanionWriter {
  abstract withOwner<T>(
    owner: AccountOwner,
    operation: (mutation: CompanionMutation) => Promise<T>
  ): Promise<T>;
}
