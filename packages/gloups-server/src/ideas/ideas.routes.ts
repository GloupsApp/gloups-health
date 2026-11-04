import { Effect } from 'effect';
import { BadRequestException, HttpException } from '../http/errors';
import { eventStream, typedEvent } from '../ai/sse';
import { isoDateSchema, mealTypeSchema } from '@mioum/contracts';
import { z } from 'zod';
import type { IdeasService } from './ideas.service';
import type { RouteRegistrar } from '../http/router';

const askSchema = z.object({
  date: isoDateSchema,
  mealType: mealTypeSchema,
});

export function registerIdeasRoutes(routes: RouteRegistrar, ideas: IdeasService): void {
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
          ideas.stream(userId, parsed.data.mealType, parsed.data.date, (value) => send(typedEvent(value))),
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
