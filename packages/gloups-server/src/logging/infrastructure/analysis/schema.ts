import { Data } from 'effect';
import { z } from 'zod';
import { estimationItemSchema, estimationSchema } from '@gloups/contracts';

/**
 * The photo answer, lighter than the meal it becomes: a line matched to Ciqual
 * leaves its figures to the table, so no time goes into numbers that get replaced.
 */
export const photoEstimationItemSchema = estimationItemSchema.extend({
  kcal: z.number().int().min(0).max(5000).nullable(),
  proteinG: z.number().min(0).max(400).nullable(),
  carbG: z.number().min(0).max(800).nullable(),
  fatG: z.number().min(0).max(400).nullable(),
  fiberG: z.number().min(0).max(200).nullable(),
  alcoholG: z.number().min(0).max(300).nullable(),
});

export const photoEstimationSchema = estimationSchema.extend({
  items: z.array(photoEstimationItemSchema).min(1).max(20),
});

export type PhotoEstimationItem = z.infer<typeof photoEstimationItemSchema>;
export type PhotoEstimation = z.infer<typeof photoEstimationSchema>;

let cached: Record<string, unknown> | null = null;
let cachedPhoto: Record<string, unknown> | null = null;

/** Built once per shape: it never varies, and it is a walk of the whole schema. */
function toModelSchema(schema: z.ZodType): Record<string, unknown> {
  // The dialect marker zod emits is refused: the reader resolves it as a
  // remote reference and finds nothing.
  const { $schema, ...rest } = z.toJSONSchema(schema, { io: 'input' }) as Record<string, unknown>;
  void $schema;
  return rest;
}

/** The estimation shape as JSON Schema, for the paths that cannot take a zod object. */
export function estimationJsonSchema(): Record<string, unknown> {
  cached ??= toModelSchema(estimationSchema);
  return cached;
}

export function photoEstimationJsonSchema(): Record<string, unknown> {
  cachedPhoto ??= toModelSchema(photoEstimationSchema);
  return cachedPhoto;
}

export class UnparseableEstimation extends Data.TaggedError('UnparseableEstimation')<{
  readonly message: 'estimation_unparseable' | 'correction_unparseable';
}> {}
