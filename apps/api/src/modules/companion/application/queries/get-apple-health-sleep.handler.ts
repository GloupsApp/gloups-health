import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetAppleHealthSleepQuery } from "@companion/application/queries/get-apple-health-sleep.query";
import { healthImportWindowMs } from "@companion/domain/apple-health-observation";
import { summarizeSleep } from "@companion/domain/apple-health-sleep";
import type { SleepView } from "@companion/domain/apple-health-sleep";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetAppleHealthSleepQuery)
export class GetAppleHealthSleepHandler implements IQueryHandler<GetAppleHealthSleepQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  async execute({
    owner,
    timeZone,
  }: GetAppleHealthSleepQuery): Promise<SleepView> {
    const snapshot = await this.reader.sleep(
      owner,
      new Date(Date.now() - healthImportWindowMs)
    );

    if (snapshot === null) {
      return { state: "storage_required" };
    }

    return {
      lastImportedAt: snapshot.lastImportedAt,
      night: summarizeSleep(snapshot.samples, timeZone),
      settingsRevision: snapshot.settingsRevision,
      sourceRevision: snapshot.sourceRevision,
      state: "ready",
    };
  }
}
