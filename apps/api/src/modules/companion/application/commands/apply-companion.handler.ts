import { createHash } from "node:crypto";

import { ApplyCompanionCommand } from "@companion/application/commands/apply-companion.command";
import {
  commandDate,
  projectCommandResult,
} from "@companion/application/companion-command";
import type {
  CompanionCommand,
  CommandResult,
  DayCommand,
  SettingsCommand,
} from "@companion/application/companion-command";
import { CompanionWriter } from "@companion/application/ports/companion-writer.port";
import type { CompanionMutation } from "@companion/application/ports/companion-writer.port";
import { visibleDay } from "@companion/domain/companion";
import type { CompanionSettings } from "@companion/domain/companion";
import { CompanionError } from "@companion/domain/companion-error";
import {
  changeSettings,
  recordCheckIn,
  removeCheckIn,
  requireDayChangePermission,
} from "@companion/domain/companion-transitions";
import { Inject } from "@nestjs/common";
import { CommandHandler } from "@nestjs/cqrs";
import type { ICommandHandler } from "@nestjs/cqrs";

@CommandHandler(ApplyCompanionCommand)
export class ApplyCompanionHandler implements ICommandHandler<ApplyCompanionCommand> {
  private readonly writer: CompanionWriter;

  constructor(@Inject(CompanionWriter) writer: CompanionWriter) {
    this.writer = writer;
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

  private static async settings(
    input: SettingsCommand,
    current: CompanionSettings,
    mutation: CompanionMutation
  ): Promise<CommandResult> {
    const settings = changeSettings(current, input, new Date());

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

  private static async changeDay(
    input: DayCommand,
    current: CompanionSettings,
    mutation: CompanionMutation
  ): Promise<CommandResult> {
    requireDayChangePermission(current, input);
    const previous = await mutation.day(commandDate(input));

    const day =
      input.kind === "delete_check_in"
        ? removeCheckIn(previous, input)
        : recordCheckIn(previous, input, new Date());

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
    const digest = createHash("sha256")
      .update(ApplyCompanionHandler.canonical(input))
      .digest("hex");

    return this.writer.withOwner(owner, async (mutation) => {
      const current = await mutation.settings();
      const receipt = await mutation.receipt(input.requestId);

      if (receipt) {
        if (receipt.digest !== digest) {
          throw new CompanionError("COMMAND_CONFLICT");
        }

        return projectCommandResult({
          day:
            receipt.kind === "settings"
              ? null
              : await mutation.day(receipt.date),
          receipt,
          settings: current,
        });
      }

      const result =
        input.kind === "settings"
          ? await ApplyCompanionHandler.settings(input, current, mutation)
          : await ApplyCompanionHandler.changeDay(input, current, mutation);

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
