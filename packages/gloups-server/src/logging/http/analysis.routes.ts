import { Effect } from 'effect';
import { BadRequestException } from '../../http/errors';
import { z } from 'zod';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { Analysis } from '../application/analysis';
import type { TextRequest } from '../application/estimations';
import type { MealUpstream, NotFood } from '../domain/errors';

const analyseTextSchema = z.object({
  requestId: z.string().min(8).max(64).optional(),
  text: z.string().min(2).max(1000),
  eatenAt: z.coerce.date().optional(),
  source: z.enum(['text', 'voice']).default('text'),
});

/** A refusal from outside comes back whole: the coach tells a spent quota by its class. */
function httpFailure(error: MealUpstream | NotFood): Error {
  return error._tag === 'NotFood' ? new BadRequestException('not_food') : error.cause;
}

/** The shape routes and other services use: HTTP failures and plain ids. */
export function analysisService(analysis: Analysis['Service']) {
  return {
    analyseText: (input: Omit<TextRequest, 'userId'> & { userId: string }) =>
      analysis.analyseText({ ...input, userId: UserId.make(input.userId) }).pipe(Effect.mapError(httpFailure)),
  };
}

export type AnalysisService = ReturnType<typeof analysisService>;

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
