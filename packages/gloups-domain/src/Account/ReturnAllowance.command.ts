import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { PersonId } from '../Person.id.ts';

const returned = {
  runId: Schema.String,
  /** The model was asked, and paid, for nothing: no food in it, or stopped before a word. */
  wasted: Schema.Boolean,
};

/** Nothing came of it, so it costs nothing. */
export class AnalysisReturned extends Domain.Event('AnalysisReturned', returned) {}

export class QuestionReturned extends Domain.Event('QuestionReturned', returned) {}

/**
 * Gives back what a run was set aside, once, if anything was. What was wasted
 * comes back `MAX_WASTED` times: without end, the free plan would pay for as
 * many answers as anyone asks. Only the server sends it.
 */
export class ReturnAllowance extends Domain.Command('ReturnAllowance', {
  input: { person: PersonId, ...returned },
  events: [AnalysisReturned, QuestionReturned],
}) {}
