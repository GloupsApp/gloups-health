import type { ApplyCompanionCommand } from "@companion/apply-companion.command";
import { commandDate } from "@companion/companion-command";
import type {
  CompanionCommand,
  CommandResult,
  DayCommand,
  SettingsCommand,
} from "@companion/companion-command";
import type {
  CompanionMutation,
  CompanionWriter,
} from "@companion/companion-writer.port";
import { visibleDay } from "@companion/domain/companion";
import type { CompanionSettings } from "@companion/domain/companion";
import { CompanionError } from "@companion/domain/companion-error";
import {
  changeSettings,
  recordCheckIn,
  removeCheckIn,
  requireDayChangePermission,
} from "@companion/domain/companion-transitions";

export class ApplyCompanionService {
  private readonly writer: CompanionWriter;
  private readonly now: () => Date;
  private readonly fingerprint: (value: string) => string;
  constructor(
    writer: CompanionWriter,
    now: () => Date,
    fingerprint: (value: string) => string
  ) {
    this.writer = writer;
    this.now = now;
    this.fingerprint = fingerprint;
  }

  private static canonical(input: CompanionCommand): string {
    switch (input.kind) {
      case "settings": {
        return JSON.stringify([
          input.kind,
          input.expectedSettingsRevision,
          input.focus,
          input.storage.wordingVersion,
          input.storage.granted,
        ]);
      }

      case "create_check_in": {
        return JSON.stringify([
          input.kind,
          input.expectedSettingsRevision,
          input.expectedDayRevision,
          input.observationTime.calendarDate,
          input.observationTime.timeZone,
          input.observationTime.observedAt,
          input.energy,
          input.mood,
          input.note ?? null,
        ]);
      }

      case "edit_check_in": {
        return JSON.stringify([
          input.kind,
          input.expectedSettingsRevision,
          input.expectedDayRevision,
          input.calendarDate,
          input.energy,
          input.mood,
          input.note ?? null,
        ]);
      }

      case "delete_check_in": {
        return JSON.stringify([
          input.kind,
          input.expectedDayRevision,
          input.calendarDate,
        ]);
      }

      default: {
        const exhaustive: never = input;

        return exhaustive;
      }
    }
  }

  private async settings(
    input: SettingsCommand,
    current: CompanionSettings,
    mutation: CompanionMutation
  ): Promise<CommandResult> {
    const settings = changeSettings(current, input, this.now());

    await mutation.saveSettings(settings);
    await mutation.saveDecision({
      decision: settings.storage,
      revision: settings.revision,
    });

    return {
      appliedRevision: settings.revision,
      requestId: input.requestId,
      settings,
    };
  }

  private async changeDay(
    input: DayCommand,
    current: CompanionSettings,
    mutation: CompanionMutation
  ): Promise<CommandResult> {
    requireDayChangePermission(current, input);
    const previous = await mutation.day(commandDate(input));

    const day =
      input.kind === "delete_check_in"
        ? removeCheckIn(previous, input)
        : recordCheckIn(previous, input, this.now());

    if (day.revision !== previous.revision) {
      await mutation.saveDay(day);
    }

    return {
      appliedRevision: day.revision,
      day: visibleDay(current, day),
      requestId: input.requestId,
      settings: current,
    };
  }

  execute({ owner, input }: ApplyCompanionCommand): Promise<CommandResult> {
    const digest = this.fingerprint(ApplyCompanionService.canonical(input));

    return this.writer.withOwner(owner, async (mutation) => {
      const current = await mutation.settings();
      const receipt = await mutation.receipt(input.requestId);

      if (receipt) {
        if (receipt.digest !== digest) {
          throw new CompanionError("COMMAND_CONFLICT");
        }

        const result = {
          appliedRevision: receipt.revision,
          requestId: input.requestId,
          settings: current,
        };

        if (receipt.kind === "settings") {
          return result;
        }

        return {
          ...result,
          day: visibleDay(current, await mutation.day(receipt.date)),
        };
      }

      const result =
        input.kind === "settings"
          ? await this.settings(input, current, mutation)
          : await this.changeDay(input, current, mutation);

      const receiptValues = {
        digest,
        requestId: input.requestId,
        revision: result.appliedRevision,
      };

      await mutation.saveReceipt(
        input.kind === "settings"
          ? { ...receiptValues, kind: input.kind }
          : { ...receiptValues, date: commandDate(input), kind: input.kind }
      );

      return result;
    });
  }
}
