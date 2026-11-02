import type { AccountOwner } from "@accounts/public";
import { visibleDay } from "@companion/companion";
import type { CommandResult, CompanionDayView } from "@companion/companion";
import { CompanionError } from "@companion/companion-error";
import type { CompanionReader } from "@companion/companion-reader.port";

export class CompanionQueryService {
  private readonly reader: CompanionReader;
  constructor(reader: CompanionReader) {
    this.reader = reader;
  }
  settings(owner: AccountOwner) {
    return this.reader.settings(owner);
  }
  async day(owner: AccountOwner, date: string): Promise<CompanionDayView> {
    const snapshot = await this.reader.day(owner, date);

    return {
      day: visibleDay(snapshot.settings, snapshot.day),
      settings: snapshot.settings,
    };
  }
  async command(
    owner: AccountOwner,
    requestId: string
  ): Promise<CommandResult> {
    const snapshot = await this.reader.command(owner, requestId);

    if (!snapshot) {
      throw new CompanionError("NOT_FOUND");
    }

    const result = {
      appliedRevision: snapshot.receipt.revision,
      requestId: snapshot.receipt.requestId,
      settings: snapshot.settings,
    };

    return snapshot.day === null
      ? result
      : { ...result, day: visibleDay(snapshot.settings, snapshot.day) };
  }
}
