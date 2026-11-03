import { ApplyCompanionCommand } from "@companion/apply-companion.command";
import { ApplyCompanionService } from "@companion/apply-companion.service";
import { Inject } from "@nestjs/common";
import { CommandHandler } from "@nestjs/cqrs";
import type { ICommandHandler } from "@nestjs/cqrs";

@CommandHandler(ApplyCompanionCommand)
export class ApplyCompanionHandler implements ICommandHandler<ApplyCompanionCommand> {
  private readonly service: ApplyCompanionService;
  constructor(@Inject(ApplyCompanionService) service: ApplyCompanionService) {
    this.service = service;
  }
  execute(command: ApplyCompanionCommand) {
    return this.service.execute(command);
  }
}
