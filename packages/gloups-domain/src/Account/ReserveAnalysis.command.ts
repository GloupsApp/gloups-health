import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { PersonId } from '../Person.id.ts';
import { QuotaExhausted } from './QuotaExhausted.rejection.ts';

/** One analysis set aside for a run, on a UTC day. */
export class AnalysisReserved extends Domain.Event('AnalysisReserved', {
  runId: Schema.String,
  on: Schema.String,
}) {}

/** Sets an analysis aside before the model is asked. Only the server sends it. */
export class ReserveAnalysis extends Domain.Command('ReserveAnalysis', {
  input: { person: PersonId, runId: Schema.String },
  events: [AnalysisReserved],
  rejects: [QuotaExhausted],
}) {}
