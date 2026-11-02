import { CompanionQueryService } from "@companion/companion-query.service";
import { GetCompanionDayQuery } from "@companion/get-companion-day.query";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetCompanionDayQuery)
export class GetCompanionDayHandler implements IQueryHandler<GetCompanionDayQuery> {
  private readonly service: CompanionQueryService;
  constructor(@Inject(CompanionQueryService) service: CompanionQueryService) {
    this.service = service;
  }
  execute(query: GetCompanionDayQuery) {
    return this.service.day(query.owner, query.date);
  }
}
