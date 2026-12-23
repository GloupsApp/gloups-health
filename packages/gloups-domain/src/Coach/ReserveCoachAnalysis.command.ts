import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { QuotaExhausted } from '../Account/QuotaExhausted.rejection.ts';
import { AnalysisReserved } from '../Account/ReserveAnalysis.command.ts';
import { Attempt } from '../Day/limits.ts';
import { TurnId } from './Turn.id.ts';
import { TurnClosed } from './TurnClosed.rejection.ts';

/** An analysis was set aside for a gesture. The turn gives it back when it ends, unless the gesture was made. */
export class CoachAnalysisReserved extends Domain.Event('CoachAnalysisReserved', { callId: Schema.String }) {}

/** Sets an analysis aside before a gesture has the model read a meal: only the server sends it. */
export class ReserveCoachAnalysis extends Domain.Command('ReserveCoachAnalysis', {
  input: { turn: TurnId, attempt: Attempt, callId: Schema.String },
  events: [AnalysisReserved, CoachAnalysisReserved],
  rejects: [QuotaExhausted, TurnClosed],
}) {}
