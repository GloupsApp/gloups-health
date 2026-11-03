import type { AccountOwner } from "@accounts/public";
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
    const settings = await this.reader.settings(owner);

    return {
      day: {
        date,
        revision: 0,
        state: settings.storage?.granted ? "empty" : "restricted",
      },
      settings,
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

    return {
      appliedRevision: snapshot.receipt.revision,
      requestId: snapshot.receipt.requestId,
      settings: snapshot.settings,
    };
  }
}
