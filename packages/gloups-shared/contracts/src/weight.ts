import * as Schema from 'effect/Schema';
import { list } from './schema';

/** One weigh-in as GET /health/weight lists it, newest first. */
export const weightEntrySchema = Schema.Struct({
  id: Schema.String,
  measuredAt: Schema.String,
  kg: Schema.Finite,
  source: Schema.Literals(['MANUAL', 'HEALTH']),
});

export type WeightEntry = typeof weightEntrySchema.Type;

/** GET /health/weight, newest first. */
export const weightHistorySchema = Schema.Struct({ weights: list(weightEntrySchema) });
