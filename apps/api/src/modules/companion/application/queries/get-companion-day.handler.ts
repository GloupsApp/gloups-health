import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetCompanionDayQuery } from "@companion/application/queries/get-companion-day.query";
import { visibleDay } from "@companion/domain/companion";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetCompanionDayQuery)
export class GetCompanionDayHandler implements IQueryHandler<GetCompanionDayQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  async execute({ owner, date }: GetCompanionDayQuery) {
    const { day, settings } = await this.reader.day(owner, date);

    return { day: visibleDay(settings, day), settings };
  }
}
