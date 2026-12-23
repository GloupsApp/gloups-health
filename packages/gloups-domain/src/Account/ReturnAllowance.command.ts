import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { PersonId } from '../Person.id.ts';

/** The model gave nothing for it, so it costs nothing. */
export class AnalysisReturned extends Domain.Event('AnalysisReturned', { runId: Schema.String }) {}

export class QuestionReturned extends Domain.Event('QuestionReturned', { runId: Schema.String }) {}

/** Gives back what a run was set aside, once, if anything was. Only the server sends it. */
export class ReturnAllowance extends Domain.Command('ReturnAllowance', {
  input: { person: PersonId, runId: Schema.String },
  events: [AnalysisReturned, QuestionReturned],
}) {}
