import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetAppleHealthMovementQuery } from "@companion/application/queries/get-apple-health-movement.query";
import {
  healthDayBounds,
  movementView,
} from "@companion/domain/apple-health-movement";
import type { MovementView } from "@companion/domain/apple-health-movement";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetAppleHealthMovementQuery)
export class GetAppleHealthMovementHandler implements IQueryHandler<GetAppleHealthMovementQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  async execute({
    owner,
    day,
  }: GetAppleHealthMovementQuery): Promise<MovementView> {
    const bounds = healthDayBounds(day);
    const snapshot = await this.reader.movement(owner, bounds);

    return snapshot === null
      ? { state: "storage_required" }
      : movementView(
          day,
          bounds,
          new Date(),
          snapshot.settingsRevision,
          snapshot
        );
  }
}
