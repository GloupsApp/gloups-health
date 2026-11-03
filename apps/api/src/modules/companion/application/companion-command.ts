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

interface CommandRequest {
  readonly requestId: string;
}

export type SettingsCommand = SettingsChange &
  CommandRequest & { readonly kind: "settings" };

export type DayCommand =
  | (CreateCheckIn & CommandRequest)
  | ((EditCheckIn | RemoveCheckIn) &
      CommandRequest & { readonly calendarDate: string });

export type CompanionCommand = SettingsCommand | DayCommand;

export const commandDate = (command: DayCommand): string =>
  command.kind === "create_check_in"
    ? command.observationTime.calendarDate
    : command.calendarDate;

export type CommandReceipt = CommandRequest & {
  readonly digest: string;
  readonly revision: number;
} & (
    | { readonly kind: "settings" }
    | { readonly kind: DayCommand["kind"]; readonly date: string }
  );

interface SettingsCommandResult extends CommandRequest {
  readonly appliedRevision: number;
  readonly settings: CompanionSettings;
}

export type CommandResult =
  | SettingsCommandResult
  | (SettingsCommandResult & { readonly day: CompanionDay });

export interface CompanionCommandSnapshot {
  readonly receipt: CommandReceipt;
  readonly settings: CompanionSettings;
  readonly day: StoredDay | null;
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
