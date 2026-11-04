import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetCompanionSettingsQuery } from "@companion/application/queries/get-companion-settings.query";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetCompanionSettingsQuery)
export class GetCompanionSettingsHandler implements IQueryHandler<GetCompanionSettingsQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  execute({ owner }: GetCompanionSettingsQuery) {
    return this.reader.settings(owner);
  }
}
