import { ImportAppleHealthSleepCommand } from "@companion/application/commands/import-apple-health-sleep.command";
import { CompanionWriter } from "@companion/application/ports/companion-writer.port";
import { healthImportWindowMs } from "@companion/domain/apple-health-observation";
import { summarizeSleep } from "@companion/domain/apple-health-sleep";
import type { SleepView } from "@companion/domain/apple-health-sleep";
import { requireStoragePermission } from "@companion/domain/companion-transitions";
import { Inject } from "@nestjs/common";
import { CommandHandler } from "@nestjs/cqrs";
import type { ICommandHandler } from "@nestjs/cqrs";

@CommandHandler(ImportAppleHealthSleepCommand)
export class ImportAppleHealthSleepHandler implements ICommandHandler<ImportAppleHealthSleepCommand> {
  private readonly writer: CompanionWriter;

  constructor(@Inject(CompanionWriter) writer: CompanionWriter) {
    this.writer = writer;
  }

  execute({ owner, input }: ImportAppleHealthSleepCommand): Promise<SleepView> {
    return this.writer.withOwner(owner, async (mutation) => {
      const settings = await mutation.settings();
      requireStoragePermission(settings, input.expectedSettingsRevision);
      const now = new Date();
      const cutoff = new Date(now.getTime() - healthImportWindowMs);

      const samples = input.samples.filter(({ endsAt }) => {
        const end = Date.parse(endsAt);

        return end > cutoff.getTime() && end <= now.getTime();
      });

      const snapshot = await mutation.importSleep(samples, cutoff, now);

      return {
        lastImportedAt: snapshot.lastImportedAt,
        night: summarizeSleep(snapshot.samples, input.timeZone),
        settingsRevision: settings.revision,
        state: "ready",
      };
    });
  }
}
