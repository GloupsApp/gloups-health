import { z } from 'zod';

/** One weigh-in as GET /health/weight lists it, newest first. */
export const weightEntrySchema = z.object({
  id: z.string(),
  measuredAt: z.string(),
  kg: z.number(),
  source: z.enum(['MANUAL', 'HEALTH']),
});

export type WeightEntry = z.infer<typeof weightEntrySchema>;

/** GET /health/weight, newest first. */
export const weightHistorySchema = z.object({ weights: z.array(weightEntrySchema) });
