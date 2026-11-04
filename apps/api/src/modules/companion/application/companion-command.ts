import type { CommandFingerprint } from "@api/application/command-request";
import { visibleDay } from "@companion/domain/companion";
import type {
  CompanionDay,
  CompanionSettings,
  CreateCheckIn,
  EditCheckIn,
  RemoveCheckIn,
  SettingsChange,
  StoredDay,
} from "@companion/domain/companion";
import type { MealCommand, MealDay } from "@companion/domain/meal";

export type SettingsCommand = SettingsChange & { readonly kind: "settings" };

export type DayCommand =
  | CreateCheckIn
  | ((EditCheckIn | RemoveCheckIn) & { readonly calendarDate: string });

export type CompanionCommand = SettingsCommand | DayCommand | MealCommand;

export const commandDate = (command: DayCommand): string =>
  command.kind === "create_check_in"
    ? command.observationTime.calendarDate
    : command.calendarDate;

export type CommandReceiptDetails = {
  readonly revision: number;
} & (
  | { readonly kind: "settings" }
  | { readonly kind: DayCommand["kind"] | "meal"; readonly date: string }
);

export type CommandReceipt = CommandFingerprint & CommandReceiptDetails;

interface SettingsCommandResult {
  readonly appliedRevision: number;
  readonly requestId: string;
  readonly settings: CompanionSettings;
}

export type CommandResult =
  | SettingsCommandResult
  | (SettingsCommandResult & { readonly day: CompanionDay })
  | (SettingsCommandResult & { readonly mealDay: MealDay });

export type CompanionCommandState = { readonly settings: CompanionSettings } & (
  | { readonly day: StoredDay | null }
  | { readonly mealDay: MealDay }
);

export type CompanionCommandSnapshot = CompanionCommandState & {
  readonly receipt: CommandReceipt;
};

export const projectCommandResult = (
  snapshot: CompanionCommandSnapshot
): CommandResult => {
  const { receipt, settings } = snapshot;

  const result = {
    appliedRevision: receipt.revision,
    requestId: receipt.requestId,
    settings,
  };

  if ("mealDay" in snapshot) {
    return { ...result, mealDay: snapshot.mealDay };
  }

  return snapshot.day === null
    ? result
    : { ...result, day: visibleDay(settings, snapshot.day) };
};
