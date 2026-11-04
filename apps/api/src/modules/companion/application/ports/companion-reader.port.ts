import type { AccountOwner } from "@accounts/public";
import type { CompanionCommandSnapshot } from "@companion/application/companion-command";
import type {
  Bounds,
  HealthDay,
  MovementSnapshot,
} from "@companion/domain/apple-health-movement";
import type { SleepSnapshot } from "@companion/domain/apple-health-sleep";
import type { HealthConnection } from "@companion/domain/apple-health-sync";
import type { CompanionSettings, StoredDay } from "@companion/domain/companion";
import type { SharingDecision } from "@companion/domain/companion-sharing";
import type { DailyInputs, DailyWindow } from "@companion/domain/daily-context";
import type { HistoryInputs } from "@companion/domain/daily-history";
import type { BriefAttempt } from "@companion/domain/inference-brief";
import type { InferenceInputs } from "@companion/domain/inference-context";
import type { ConversationSnapshot } from "@companion/domain/inference-conversation";
import type { MealDay } from "@companion/domain/meal";

export abstract class CompanionReader {
  abstract healthConnection(owner: AccountOwner): Promise<{
    connection: HealthConnection | null;
    settings: CompanionSettings;
  }>;
  abstract healthStatus(owner: AccountOwner): Promise<{
    connection: HealthConnection | null;
    lastImportedAt: string | null;
    settings: CompanionSettings;
  }>;
  abstract movement(
    owner: AccountOwner,
    bounds: Bounds
  ): Promise<(MovementSnapshot & { settingsRevision: number }) | null>;
  abstract sleep(
    owner: AccountOwner,
    cutoff: Date
  ): Promise<(SleepSnapshot & { settingsRevision: number }) | null>;
  abstract settings(owner: AccountOwner): Promise<CompanionSettings>;
  abstract sharingDecision(
    owner: AccountOwner
  ): Promise<SharingDecision | null>;
  abstract day(
    owner: AccountOwner,
    date: string
  ): Promise<{ settings: CompanionSettings; day: StoredDay }>;
  abstract daily(
    owner: AccountOwner,
    window: DailyWindow
  ): Promise<DailyInputs>;
  abstract history(
    owner: AccountOwner,
    windows: readonly DailyWindow[]
  ): Promise<HistoryInputs>;
  abstract inferenceInputs(
    owner: AccountOwner,
    windows: readonly DailyWindow[]
  ): Promise<InferenceInputs>;
  abstract brief(
    owner: AccountOwner,
    selection: HealthDay,
    windows: readonly DailyWindow[]
  ): Promise<{ attempt: BriefAttempt; inputs: InferenceInputs } | null>;
  abstract conversation(
    owner: AccountOwner,
    briefRequestId: string,
    appleHealthEnabled: boolean
  ): Promise<{
    brief: BriefAttempt;
    inputs: InferenceInputs;
    snapshot: ConversationSnapshot;
  } | null>;
  abstract mealDay(
    owner: AccountOwner,
    date: string
  ): Promise<{ mealDay: MealDay; settings: CompanionSettings }>;
  abstract command(
    owner: AccountOwner,
    requestId: string
  ): Promise<CompanionCommandSnapshot | null>;
}
