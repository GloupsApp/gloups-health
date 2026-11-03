import { randomUUID } from "node:crypto";

import { ChangeAppleHealthCommand } from "@companion/application/commands/change-apple-health.command";
import { CompanionWriter } from "@companion/application/ports/companion-writer.port";
import { healthImportWindowMs } from "@companion/domain/apple-health-observation";
import {
  advanceHealthCursor,
  changeHealthConnection,
  viewHealthConnection,
} from "@companion/domain/apple-health-sync";
import type { HealthConnectionView } from "@companion/domain/apple-health-sync";
import { CompanionError } from "@companion/domain/companion-error";
import { requireStoragePermission } from "@companion/domain/companion-transitions";
import { Inject } from "@nestjs/common";
import { CommandHandler } from "@nestjs/cqrs";
import type { ICommandHandler } from "@nestjs/cqrs";

@CommandHandler(ChangeAppleHealthCommand)
export class ChangeAppleHealthHandler implements ICommandHandler<ChangeAppleHealthCommand> {
  private readonly writer: CompanionWriter;

  constructor(@Inject(CompanionWriter) writer: CompanionWriter) {
    this.writer = writer;
  }

  execute({
    owner,
    change,
  }: ChangeAppleHealthCommand): Promise<HealthConnectionView> {
    return this.writer.withOwner(owner, async (mutation) => {
      const settings = await mutation.settings();
      const current = await mutation.healthConnection();
      const now = new Date();

      const since = new Date(
        now.getTime() - healthImportWindowMs
      ).toISOString();

      if (change.kind === "connection") {
        if (change.input.kind === "connect") {
          requireStoragePermission(
            settings,
            change.input.expectedSettingsRevision
          );
        }

        const next = changeHealthConnection(
          current,
          change.input,
          randomUUID(),
          since
        );

        if (change.input.kind === "remove") {
          await mutation.removeHealthRecords();
        }

        await mutation.saveHealthConnection(next);

        return viewHealthConnection(next, settings);
      }

      const { input } = change;
      requireStoragePermission(settings, input.expectedSettingsRevision);

      if (input.replaceSince !== null) {
        const replacement = Date.parse(input.replaceSince);

        if (
          replacement < Date.parse(since) - 5 * 60 * 1000 ||
          replacement >= now.getTime()
        ) {
          throw new CompanionError("REVISION_CONFLICT");
        }
      }

      const next = advanceHealthCursor(
        current,
        input,
        now.toISOString(),
        input.added.length + input.removed.length > 0
      );

      const after = next.cursors.find(({ stream }) => stream === input.stream);
      const cutoff = Date.parse(after?.since ?? next.since);

      if (
        input.added.some((sample) => {
          const boundary = Date.parse(
            input.stream === "workout" ? sample.startsAt : sample.endsAt
          );

          return (
            boundary < cutoff ||
            Date.parse(sample.endsAt) > now.getTime() + 5 * 60 * 1000
          );
        })
      ) {
        throw new CompanionError("REVISION_CONFLICT");
      }

      await mutation.applyHealthRecords(input, now);
      await mutation.saveHealthConnection(next);

      return viewHealthConnection(next, settings);
    });
  }
}
