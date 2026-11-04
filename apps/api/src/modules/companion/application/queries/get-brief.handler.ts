import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetBriefQuery } from "@companion/application/queries/get-brief.query";
import { viewBrief } from "@companion/domain/inference-brief";
import type { BriefView } from "@companion/domain/inference-brief";
import {
  inferenceWindows,
  projectInferenceContext,
} from "@companion/domain/inference-context";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetBriefQuery)
export class GetBriefHandler implements IQueryHandler<GetBriefQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  async execute({
    owner,
    selection,
    appleHealthEnabled,
  }: GetBriefQuery): Promise<BriefView> {
    const snapshot = await this.reader.brief(
      owner,
      selection,
      inferenceWindows(selection, appleHealthEnabled)
    );

    if (snapshot === null) {
      return { state: "empty" };
    }

    const now = new Date();

    const context = await projectInferenceContext(
      selection,
      snapshot.inputs,
      now
    );

    return viewBrief(snapshot.attempt, context, now);
  }
}
