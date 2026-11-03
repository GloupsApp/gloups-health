import { createHash } from "node:crypto";

import { executeIdempotentCommand } from "@api/application/execute-idempotent-command";
import { ApplyCompanionCommand } from "@companion/application/commands/apply-companion.command";
import {
  commandDate,
  projectCommandResult,
} from "@companion/application/companion-command";
import type {
  CommandReceiptDetails,
  CompanionCommand,
  CompanionCommandState,
  CommandResult,
  DayCommand,
  SettingsCommand,
} from "@companion/application/companion-command";
import { CompanionWriter } from "@companion/application/ports/companion-writer.port";
import type { CompanionMutation } from "@companion/application/ports/companion-writer.port";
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

interface AppliedCommand {
  readonly details: CommandReceiptDetails;
  readonly state: CompanionCommandState;
}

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
  ): Promise<AppliedCommand> {
    const settings = changeSettings(current, input, new Date());

    await mutation.saveSettings(settings);
    await mutation.saveDecision({
      decision: settings.storage,
      revision: settings.revision,
    });

    return {
      details: { kind: input.kind, revision: settings.revision },
      state: { day: null, settings },
    };
  }

  private static async changeDay(
    input: DayCommand,
    current: CompanionSettings,
    mutation: CompanionMutation
  ): Promise<AppliedCommand> {
    requireDayChangePermission(current, input);
    const date = commandDate(input);
    const previous = await mutation.day(date);

    const day =
      input.kind === "delete_check_in"
        ? removeCheckIn(previous, input)
        : recordCheckIn(previous, input, new Date());

    if (day.revision !== previous.revision) {
      await mutation.saveDay(day);
    }

    return {
      details: { date, kind: input.kind, revision: day.revision },
      state: { day, settings: current },
    };
  }

  execute({
    owner,
    request: { payload, requestId },
  }: ApplyCompanionCommand): Promise<CommandResult> {
    const digest = createHash("sha256")
      .update(ApplyCompanionHandler.canonical(payload))
      .digest("hex");

    return this.writer.withOwner(owner, async (mutation) => {
      const current = await mutation.settings();

      const { receipt, state } = await executeIdempotentCommand(
        mutation,
        { digest, requestId },
        {
          apply: () =>
            payload.kind === "settings"
              ? ApplyCompanionHandler.settings(payload, current, mutation)
              : ApplyCompanionHandler.changeDay(payload, current, mutation),
          conflict: () => new CompanionError("COMMAND_CONFLICT"),
          replay: async (previous) => ({
            day:
              previous.kind === "settings"
                ? null
                : await mutation.day(previous.date),
            settings: current,
          }),
        }
      );

      return projectCommandResult({ receipt, ...state });
    });
  }
}
