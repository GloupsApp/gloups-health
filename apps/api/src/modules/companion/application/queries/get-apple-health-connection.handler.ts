import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetAppleHealthConnectionQuery } from "@companion/application/queries/get-apple-health-connection.query";
import { viewHealthConnection } from "@companion/domain/apple-health-sync";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetAppleHealthConnectionQuery)
export class GetAppleHealthConnectionHandler implements IQueryHandler<GetAppleHealthConnectionQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  async execute({ owner }: GetAppleHealthConnectionQuery) {
    const { connection, settings } = await this.reader.healthConnection(owner);

    return viewHealthConnection(connection, settings);
  }
}
