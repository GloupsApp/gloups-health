import type { ApplyCompanionCommand } from "@companion/apply-companion.command";
import { visibleDay } from "@companion/companion";
import type {
  CompanionCommand,
  CommandResult,
  CompanionSettings,
  CreateCheckInCommand,
  DeleteCheckInCommand,
  EditCheckInCommand,
  SettingsCommand,
} from "@companion/companion";
import { CompanionError } from "@companion/companion-error";
import type {
  CompanionMutation,
  CompanionWriter,
} from "@companion/companion-writer.port";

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
          input.calendarDate,
          input.timeZone,
          new Date(input.observedAt).toISOString(),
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
    const settings = {
      focus: input.focus,
      revision: current.revision + 1,
      storage: {
        decidedAt: this.now().toISOString(),
        granted: input.storage.granted,
        purpose: "health_record_storage",
        wordingVersion: input.storage.wordingVersion,
      },
    } satisfies CompanionSettings;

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

  private async create(
    input: CreateCheckInCommand,
    current: CompanionSettings,
    mutation: CompanionMutation
  ): Promise<CommandResult> {
    if (!current.storage?.granted) {
      throw new CompanionError("STORAGE_REQUIRED");
    }

    const previous = await mutation.day(input.calendarDate);

    if (
      previous.revision !== input.expectedDayRevision ||
      previous.checkIn !== null
    ) {
      throw new CompanionError("REVISION_CONFLICT");
    }

    const recordedAt = this.now().toISOString();

    const checkIn = {
      energy: input.energy,
      mood: input.mood,
      observedAt: new Date(input.observedAt).toISOString(),
      recordedAt,
      timeZone: input.timeZone,
      updatedAt: recordedAt,
    };

    const day = {
      checkIn:
        input.note === undefined ? checkIn : { ...checkIn, note: input.note },
      date: input.calendarDate,
      revision: previous.revision + 1,
    };

    await mutation.saveDay(day);

    return {
      appliedRevision: day.revision,
      day: visibleDay(current, day),
      requestId: input.requestId,
      settings: current,
    };
  }

  private async edit(
    input: EditCheckInCommand,
    current: CompanionSettings,
    mutation: CompanionMutation
  ): Promise<CommandResult> {
    if (!current.storage?.granted) {
      throw new CompanionError("STORAGE_REQUIRED");
    }

    const previous = await mutation.day(input.calendarDate);

    if (
      previous.revision !== input.expectedDayRevision ||
      previous.checkIn === null
    ) {
      throw new CompanionError("REVISION_CONFLICT");
    }

    const checkIn = {
      energy: input.energy,
      mood: input.mood,
      observedAt: previous.checkIn.observedAt,
      recordedAt: previous.checkIn.recordedAt,
      timeZone: previous.checkIn.timeZone,
      updatedAt: this.now().toISOString(),
    };

    const day = {
      checkIn:
        input.note === undefined ? checkIn : { ...checkIn, note: input.note },
      date: input.calendarDate,
      revision: previous.revision + 1,
    };

    await mutation.saveDay(day);

    return {
      appliedRevision: day.revision,
      day: visibleDay(current, day),
      requestId: input.requestId,
      settings: current,
    };
  }

  private static async remove(
    input: DeleteCheckInCommand,
    current: CompanionSettings,
    mutation: CompanionMutation
  ): Promise<CommandResult> {
    const previous = await mutation.day(input.calendarDate);

    if (previous.revision !== input.expectedDayRevision) {
      throw new CompanionError("REVISION_CONFLICT");
    }

    if (previous.revision === 0) {
      throw new CompanionError("NOT_FOUND");
    }

    if (previous.checkIn === null) {
      return {
        appliedRevision: previous.revision,
        day: visibleDay(current, previous),
        requestId: input.requestId,
        settings: current,
      };
    }

    const day = {
      checkIn: null,
      date: input.calendarDate,
      revision: previous.revision + 1,
    };

    await mutation.saveDay(day);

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

      if (
        input.kind !== "delete_check_in" &&
        current.revision !== input.expectedSettingsRevision
      ) {
        throw new CompanionError("REVISION_CONFLICT");
      }

      let result: CommandResult;

      switch (input.kind) {
        case "settings": {
          result = await this.settings(input, current, mutation);
          break;
        }

        case "create_check_in": {
          result = await this.create(input, current, mutation);
          break;
        }

        case "edit_check_in": {
          result = await this.edit(input, current, mutation);
          break;
        }

        case "delete_check_in": {
          result = await ApplyCompanionService.remove(input, current, mutation);
          break;
        }

        default: {
          const exhaustive: never = input;

          return exhaustive;
        }
      }

      const receiptValues = {
        digest,
        requestId: input.requestId,
        revision: result.appliedRevision,
      };

      await mutation.saveReceipt(
        input.kind === "settings"
          ? { ...receiptValues, kind: input.kind }
          : { ...receiptValues, date: input.calendarDate, kind: input.kind }
      );

      return result;
    });
  }
}
