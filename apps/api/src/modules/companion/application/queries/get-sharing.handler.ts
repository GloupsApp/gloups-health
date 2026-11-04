import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetSharingQuery } from "@companion/application/queries/get-sharing.query";
import { viewSharing } from "@companion/domain/companion-sharing";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetSharingQuery)
export class GetSharingHandler implements IQueryHandler<GetSharingQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  async execute({ owner }: GetSharingQuery) {
    return viewSharing(await this.reader.sharingDecision(owner));
  }
}
