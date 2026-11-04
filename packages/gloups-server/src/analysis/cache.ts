import { estimationSchema, type Estimation } from '@mioum/contracts';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * A hit is only a hit if it still parses: a row written before the estimation
 * schema gained a field is stale, and re-asking the model costs less than
 * serving a meal with a macro missing.
 */
export async function readCachedEstimation(
  prisma: PrismaService,
  hash: string,
): Promise<{ estimation: Estimation; model: string } | null> {
  const row = await prisma.analysisCache.findUnique({ where: { hash } });
  if (row === null) return null;

  const parsed = estimationSchema.safeParse(row.result);
  if (!parsed.success) return null;

  await prisma.analysisCache.update({ where: { hash }, data: { hits: { increment: 1 } } });
  // The model that answered travels with the result: a replay is the same
  // estimate, made by the same model, and the fiche should say so.
  return { estimation: parsed.data, model: row.model };
}

/**
 * Upsert rather than insert: a row the reader refused as stale is still a row,
 * and the answer that replaces it has to be allowed to land on top of it.
 */
export async function writeCachedEstimation(
  prisma: PrismaService,
  hash: string,
  estimation: Estimation,
  model: string,
): Promise<void> {
  await prisma.analysisCache.upsert({
    where: { hash },
    update: { result: estimation, model, hits: 0 },
    create: { hash, result: estimation, model },
  });
}
