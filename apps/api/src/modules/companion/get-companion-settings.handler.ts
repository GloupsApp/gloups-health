import { CompanionQueryService } from "@companion/companion-query.service";
import { GetCompanionSettingsQuery } from "@companion/get-companion-settings.query";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetCompanionSettingsQuery)
export class GetCompanionSettingsHandler implements IQueryHandler<GetCompanionSettingsQuery> {
  private readonly service: CompanionQueryService;
  constructor(@Inject(CompanionQueryService) service: CompanionQueryService) {
    this.service = service;
  }
  execute(query: GetCompanionSettingsQuery) {
    return this.service.settings(query.owner);
  }
}
