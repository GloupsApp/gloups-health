import { CompanionQueryService } from "@companion/companion-query.service";
import { GetCompanionCommandQuery } from "@companion/get-companion-command.query";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetCompanionCommandQuery)
export class GetCompanionCommandHandler implements IQueryHandler<GetCompanionCommandQuery> {
  private readonly service: CompanionQueryService;
  constructor(@Inject(CompanionQueryService) service: CompanionQueryService) {
    this.service = service;
  }
  execute(query: GetCompanionCommandQuery) {
    return this.service.command(query.owner, query.requestId);
  }
}
