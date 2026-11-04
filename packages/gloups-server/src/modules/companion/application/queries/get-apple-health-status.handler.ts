import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetAppleHealthStatusQuery } from "@companion/application/queries/get-apple-health-status.query";
import { viewHealthConnection } from "@companion/domain/apple-health-sync";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetAppleHealthStatusQuery)
export class GetAppleHealthStatusHandler implements IQueryHandler<GetAppleHealthStatusQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  async execute({ owner }: GetAppleHealthStatusQuery) {
    const { connection, lastImportedAt, settings } =
      await this.reader.healthStatus(owner);

    return { ...viewHealthConnection(connection, settings), lastImportedAt };
  }
}
