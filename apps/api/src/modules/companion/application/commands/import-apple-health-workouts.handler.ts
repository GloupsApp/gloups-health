import { ImportAppleHealthWorkoutsCommand } from "@companion/application/commands/import-apple-health-workouts.command";
import { CompanionWriter } from "@companion/application/ports/companion-writer.port";
import {
  healthDayBounds,
  movementImportWindow,
  movementView,
} from "@companion/domain/apple-health-movement";
import type { MovementView } from "@companion/domain/apple-health-movement";
import { CompanionError } from "@companion/domain/companion-error";
import { requireStoragePermission } from "@companion/domain/companion-transitions";
import { Inject } from "@nestjs/common";
import { CommandHandler } from "@nestjs/cqrs";
import type { ICommandHandler } from "@nestjs/cqrs";

@CommandHandler(ImportAppleHealthWorkoutsCommand)
export class ImportAppleHealthWorkoutsHandler implements ICommandHandler<ImportAppleHealthWorkoutsCommand> {
  private readonly writer: CompanionWriter;

  constructor(@Inject(CompanionWriter) writer: CompanionWriter) {
    this.writer = writer;
  }

  execute({
    owner,
    input,
  }: ImportAppleHealthWorkoutsCommand): Promise<MovementView> {
    return this.writer.withOwner(owner, async (mutation) => {
      const settings = await mutation.settings();
      requireStoragePermission(settings, input.expectedSettingsRevision);

      const day = { date: input.date, timeZone: input.timeZone };
      const bounds = healthDayBounds(day);
      const now = new Date();
      const window = movementImportWindow(bounds, now);

      if (window === null) {
        throw new CompanionError("REVISION_CONFLICT");
      }

      const samples = input.samples.filter(({ startsAt, endsAt }) => {
        const start = Date.parse(startsAt);

        return (
          start >= window.start &&
          start < window.end &&
          Date.parse(endsAt) <= now.getTime()
        );
      });

      const snapshot = await mutation.importWorkouts(samples, bounds, now);

      return movementView(day, bounds, now, settings.revision, snapshot);
    });
  }
}
