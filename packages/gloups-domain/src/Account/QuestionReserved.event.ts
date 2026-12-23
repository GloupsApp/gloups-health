import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

/** One question to the coach set aside for a run, in the UTC week of this Monday. A decision records it. */
export class QuestionReserved extends Domain.Event('QuestionReserved', {
  runId: Schema.String,
  week: Schema.String,
}) {}
