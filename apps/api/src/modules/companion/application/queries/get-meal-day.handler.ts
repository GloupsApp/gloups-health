import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetMealDayQuery } from "@companion/application/queries/get-meal-day.query";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetMealDayQuery)
export class GetMealDayHandler implements IQueryHandler<GetMealDayQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  execute({ owner, date }: GetMealDayQuery) {
    return this.reader.mealDay(owner, date);
  }
}
