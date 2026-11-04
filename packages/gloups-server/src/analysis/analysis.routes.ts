import { Effect } from 'effect';
import { BadRequestException } from '../http/errors';
import { z } from 'zod';
import type { AnalysisService } from './analysis.service';
import type { RouteRegistrar } from '../http/router';

const analyseTextSchema = z.object({
  requestId: z.string().min(8).max(64).optional(),
  text: z.string().min(2).max(1000),
  eatenAt: z.coerce.date().optional(),
  source: z.enum(['text', 'voice']).default('text'),
});

export function registerAnalysisRoutes(routes: RouteRegistrar, analysis: AnalysisService): void {
  routes.authenticated(
    'POST',
    '/analysis/text',
    ({ userId, body }) => {
      const parsed = analyseTextSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));

      return analysis.analyseText({
        userId,
        requestId: parsed.data.requestId,
        text: parsed.data.text,
        eatenAt: parsed.data.eatenAt ?? new Date(),
        source: parsed.data.source,
      });
    },
    { body: true },
  );
}
