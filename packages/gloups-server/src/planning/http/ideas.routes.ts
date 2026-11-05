import { Effect } from 'effect';
import { AiAnswerError } from '../../ai/errors';
import { eventStream, typedEvent } from '../../ai/sse';
import { BadRequestException, HttpException } from '../../http/errors';
import { isoDateSchema, mealTypeSchema } from '@gloups/contracts';
import { z } from 'zod';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { Ideas } from '../application/ideas';

const askSchema = z.object({
  date: isoDateSchema,
  mealType: mealTypeSchema,
});

export function registerIdeasRoutes(routes: RouteRegistrar, ideas: Ideas['Service']): void {
  /**
   * Server-sent events rather than one response: three meals take the better
   * part of a minute to write, and a sheet that shows the first after a few
   * seconds is a different thing from a spinner.
   */
  routes.authenticated(
    'POST',
    '/ideas',
    ({ userId, body }) => {
      const parsed = askSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));

      return eventStream(
        (send) =>
          ideas
            .stream(UserId.make(userId), parsed.data.mealType, parsed.data.date, (value) =>
              send(typedEvent(value)),
            )
            .pipe(Effect.mapError(() => new AiAnswerError({ workflow: 'ideas' }))),
        {
          heartbeat: 'still thinking',
          onError(error) {
            const code = error instanceof HttpException ? error.getResponse().code : undefined;
            return typeof code === 'string' ? code : 'stream_failed';
          },
        },
      );
    },
    { body: true },
  );
}
