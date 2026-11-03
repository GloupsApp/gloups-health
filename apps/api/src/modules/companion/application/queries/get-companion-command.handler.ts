import { projectCommandResult } from "@companion/application/companion-command";
import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetCompanionCommandQuery } from "@companion/application/queries/get-companion-command.query";
import { CompanionError } from "@companion/domain/companion-error";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetCompanionCommandQuery)
export class GetCompanionCommandHandler implements IQueryHandler<GetCompanionCommandQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  async execute({ owner, requestId }: GetCompanionCommandQuery) {
    const snapshot = await this.reader.command(owner, requestId);

    if (!snapshot) {
      throw new CompanionError("NOT_FOUND");
    }

    return projectCommandResult(snapshot);
  }
}
