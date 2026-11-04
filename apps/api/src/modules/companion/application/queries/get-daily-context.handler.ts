import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetDailyContextQuery } from "@companion/application/queries/get-daily-context.query";
import { dailyWindow, projectDaily } from "@companion/domain/daily-context";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetDailyContextQuery)
export class GetDailyContextHandler implements IQueryHandler<GetDailyContextQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  async execute({
    owner,
    selection,
    appleHealthEnabled,
  }: GetDailyContextQuery) {
    const now = new Date();
    const window = dailyWindow(selection, appleHealthEnabled);
    const inputs = await this.reader.daily(owner, window);

    return projectDaily(inputs, window, now);
  }
}
