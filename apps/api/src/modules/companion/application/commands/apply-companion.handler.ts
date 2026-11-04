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
  requireStoragePermission,
} from "@companion/domain/companion-transitions";
import { recordMeal, summarizeMeals } from "@companion/domain/meal";
import type { MealCommand } from "@companion/domain/meal";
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

      case "create_meal":
      case "edit_meal": {
        return JSON.stringify([
          input.kind,
          input.expectedSettingsRevision,
          input.kind === "edit_meal"
            ? [input.mealId, input.expectedMealRevision]
            : null,
          input.observationTime.calendarDate,
          input.observationTime.observedAt,
          input.observationTime.timeZone,
          input.name,
          input.details,
          ...(input.nutrition === undefined ? [] : [input.nutrition]),
        ]);
      }

      case "delete_meal": {
        return JSON.stringify([
          input.kind,
          input.calendarDate,
          input.mealId,
          input.expectedMealRevision,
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

    if (current.storage?.granted === true && !settings.storage.granted) {
      await mutation.conversation.retireContent();
    }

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

  private static async changeMeal(
    input: MealCommand,
    requestId: string,
    current: CompanionSettings,
    mutation: CompanionMutation
  ): Promise<AppliedCommand> {
    if (input.kind !== "delete_meal") {
      requireStoragePermission(current, input.expectedSettingsRevision);
    }

    const date =
      input.kind === "delete_meal"
        ? input.calendarDate
        : input.observationTime.calendarDate;

    const id = input.kind === "create_meal" ? requestId : input.mealId;
    const previous = await mutation.meal(date, id);

    if (input.kind === "create_meal") {
      if (previous !== null) {
        throw new CompanionError("COMMAND_CONFLICT");
      }
    } else {
      if (previous === null) {
        throw new CompanionError("NOT_FOUND");
      }

      if (previous.revision !== input.expectedMealRevision) {
        throw new CompanionError("REVISION_CONFLICT");
      }
    }

    await (input.kind === "delete_meal"
      ? mutation.removeMeal(id)
      : mutation.saveMeal(date, recordMeal(previous, input, id, new Date())));

    return {
      details: { date, kind: "meal", revision: (previous?.revision ?? 0) + 1 },
      state: {
        mealDay: summarizeMeals(
          date,
          current.storage?.granted ? await mutation.meals(date) : []
        ),
        settings: current,
      },
    };
  }

  private static applyCommand(
    input: CompanionCommand,
    requestId: string,
    current: CompanionSettings,
    mutation: CompanionMutation
  ): Promise<AppliedCommand> {
    switch (input.kind) {
      case "settings": {
        return ApplyCompanionHandler.settings(input, current, mutation);
      }

      case "create_check_in":
      case "edit_check_in":
      case "delete_check_in": {
        return ApplyCompanionHandler.changeDay(input, current, mutation);
      }

      case "create_meal":
      case "edit_meal":
      case "delete_meal": {
        return ApplyCompanionHandler.changeMeal(
          input,
          requestId,
          current,
          mutation
        );
      }

      default: {
        const exhaustive: never = input;

        return exhaustive;
      }
    }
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
            ApplyCompanionHandler.applyCommand(
              payload,
              requestId,
              current,
              mutation
            ),
          conflict: () => new CompanionError("COMMAND_CONFLICT"),
          replay: async (previous) =>
            previous.kind === "meal"
              ? {
                  mealDay: summarizeMeals(
                    previous.date,
                    current.storage?.granted
                      ? await mutation.meals(previous.date)
                      : []
                  ),
                  settings: current,
                }
              : {
                  day:
                    previous.kind === "settings"
                      ? null
                      : await mutation.day(previous.date),
                  settings: current,
                },
        }
      );

      return projectCommandResult({ receipt, ...state });
    });
  }
}
