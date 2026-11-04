import { ChangeSharingCommand } from "@companion/application/commands/change-sharing.command";
import { CompanionWriter } from "@companion/application/ports/companion-writer.port";
import {
  changeSharing,
  viewSharing,
} from "@companion/domain/companion-sharing";
import { Inject } from "@nestjs/common";
import { CommandHandler } from "@nestjs/cqrs";
import type { ICommandHandler } from "@nestjs/cqrs";

@CommandHandler(ChangeSharingCommand)
export class ChangeSharingHandler implements ICommandHandler<ChangeSharingCommand> {
  private readonly writer: CompanionWriter;

  constructor(@Inject(CompanionWriter) writer: CompanionWriter) {
    this.writer = writer;
  }

  execute({ owner, change }: ChangeSharingCommand) {
    return this.writer.withOwner(owner, async (mutation) => {
      const current = await mutation.sharingDecision();
      const previous = await mutation.sharingDecision(change.requestId);
      const decision = changeSharing(current, previous, change, new Date());

      if (decision !== null) {
        await mutation.saveSharingDecision(decision);

        if (current?.granted === true && !decision.granted) {
          await mutation.conversation.retireContent();
        }
      }

      return viewSharing(decision ?? current);
    });
  }
}
