import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetInferenceContextQuery } from "@companion/application/queries/get-inference-context.query";
import {
  inferenceWindows,
  projectInferenceContext,
} from "@companion/domain/inference-context";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetInferenceContextQuery)
export class GetInferenceContextHandler implements IQueryHandler<GetInferenceContextQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  async execute({
    owner,
    selection,
    appleHealthEnabled,
  }: GetInferenceContextQuery) {
    const now = new Date();
    const windows = inferenceWindows(selection, appleHealthEnabled);
    const inputs = await this.reader.inferenceInputs(owner, windows);

    return projectInferenceContext(selection, inputs, now);
  }
}
