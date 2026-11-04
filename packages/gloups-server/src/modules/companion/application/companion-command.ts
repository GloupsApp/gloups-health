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

export type SettingsCommand = SettingsChange & { readonly kind: "settings" };

export type DayCommand =
  | CreateCheckIn
  | ((EditCheckIn | RemoveCheckIn) & { readonly calendarDate: string });

export type CompanionCommand = SettingsCommand | DayCommand;

export const commandDate = (command: DayCommand): string =>
  command.kind === "create_check_in"
    ? command.observationTime.calendarDate
    : command.calendarDate;

export type CommandReceiptDetails = {
  readonly revision: number;
} & (
  | { readonly kind: "settings" }
  | { readonly kind: DayCommand["kind"]; readonly date: string }
);

export type CommandReceipt = CommandFingerprint & CommandReceiptDetails;

interface SettingsCommandResult {
  readonly appliedRevision: number;
  readonly requestId: string;
  readonly settings: CompanionSettings;
}

export type CommandResult =
  | SettingsCommandResult
  | (SettingsCommandResult & { readonly day: CompanionDay });

export interface CompanionCommandState {
  readonly settings: CompanionSettings;
  readonly day: StoredDay | null;
}

export interface CompanionCommandSnapshot extends CompanionCommandState {
  readonly receipt: CommandReceipt;
}

export const projectCommandResult = ({
  receipt,
  settings,
  day,
}: CompanionCommandSnapshot): CommandResult => {
  const result = {
    appliedRevision: receipt.revision,
    requestId: receipt.requestId,
    settings,
  };

  return day === null ? result : { ...result, day: visibleDay(settings, day) };
};
