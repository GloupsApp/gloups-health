import type { ApplyCompanionCommand } from "@companion/apply-companion.command";
import type { CommandResult, CompanionSettings } from "@companion/companion";
import { CompanionError } from "@companion/companion-error";
import type { CompanionWriter } from "@companion/companion-writer.port";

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

  execute({ owner, input }: ApplyCompanionCommand): Promise<CommandResult> {
    const digest = this.fingerprint(
      JSON.stringify([
        input.kind,
        input.expectedSettingsRevision,
        input.focus,
        input.storage.wordingVersion,
        input.storage.granted,
      ])
    );

    return this.writer.withOwner(owner, async (mutation) => {
      const current = await mutation.settings();
      const receipt = await mutation.receipt(input.requestId);

      if (receipt) {
        if (receipt.digest !== digest) {
          throw new CompanionError("COMMAND_CONFLICT");
        }

        return {
          appliedRevision: receipt.revision,
          requestId: input.requestId,
          settings: current,
        };
      }

      if (current.revision !== input.expectedSettingsRevision) {
        throw new CompanionError("REVISION_CONFLICT");
      }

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
      await mutation.saveReceipt({
        digest,
        kind: input.kind,
        requestId: input.requestId,
        revision: settings.revision,
      });

      return {
        appliedRevision: settings.revision,
        requestId: input.requestId,
        settings,
      };
    });
  }
}
