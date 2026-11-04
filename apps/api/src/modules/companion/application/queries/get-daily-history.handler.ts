import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetDailyHistoryQuery } from "@companion/application/queries/get-daily-history.query";
import {
  historyWindows,
  projectHistory,
} from "@companion/domain/daily-history";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetDailyHistoryQuery)
export class GetDailyHistoryHandler implements IQueryHandler<GetDailyHistoryQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  async execute({
    owner,
    selection,
    appleHealthEnabled,
  }: GetDailyHistoryQuery) {
    const now = new Date();
    const windows = historyWindows(selection, appleHealthEnabled);
    const inputs = await this.reader.history(owner, windows);

    return projectHistory(selection, inputs, now);
  }
}
