import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import type { QuotaService } from '../../account/http/quota';
import { event, eventStream } from '../../ai/sse';
import { GloupsApi } from '../../http/api';
import { BadRequestException, NotFoundException } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { created, ok } from '../../http/request';
import type { Coach, PlateNotFound } from '../application/coach';
import type { CoachUpstream } from '../application/coach-ports';
import type { TipUpstream } from '../application/tip-ports';
import type { Tips } from '../application/tips';
import type { InvalidTipAction } from '../domain/tips';

/** The one place a coach failure takes on an HTTP shape. */
function httpFailure(error: CoachUpstream | PlateNotFound): Error {
  return error._tag === 'CoachUpstream' ? error.cause : new NotFoundException('plate_not_found');
}

function tipFailure(error: InvalidTipAction | TipUpstream): Error {
  return error._tag === 'TipUpstream' ? error.cause : new BadRequestException('invalid_action');
}

export function coachRoutes(coach: Coach['Service'], tips: Tips['Service'], quota: QuotaService) {
  return HttpApiBuilder.group(GloupsApi, 'coach', (handlers) =>
    handlers
      .handle('messages', () =>
        CurrentUser.use((userId) =>
          Effect.all(
            {
              messages: coach.history(userId),
              lever: coach.lever(userId),
              quota: quota.peekCoach(userId),
            },
            { concurrency: 'unbounded' },
          ),
        ).pipe(ok),
      )
      .handle('clear', () => CurrentUser.use((userId) => coach.clear(userId)).pipe(Effect.asVoid))
      /** Notes the plate an answer portioned out, through the same analysis as a typed meal. */
      .handle('plate', ({ params }) =>
        CurrentUser.use((userId) =>
          coach.notePlate(userId, params.id).pipe(
            Effect.map((meal) => ({ meal })),
            Effect.mapError(httpFailure),
          ),
        ).pipe(created),
      )
      /** Server-sent events: the answer is read as it is written. */
      .handle('ask', ({ payload }) =>
        CurrentUser.use((userId) =>
          eventStream(
            (send) =>
              Effect.gen(function* () {
                const reply = yield* coach
                  .ask(userId, payload.text, (value) => {
                    if (value === null) return send(event('reset', {}));
                    if (typeof value === 'string') return send(event('delta', { text: value }));
                    return send(event('status', value));
                  })
                  .pipe(Effect.mapError(httpFailure));
                yield* send(event('done', reply));
              }),
            { preflight: 'forward' },
          ),
        ),
      )
      .handle('tips', ({ params }) =>
        CurrentUser.use((userId) =>
          tips.suggest(userId, params.id).pipe(
            Effect.map((list) => ({ tips: list })),
            Effect.mapError(() => new NotFoundException('meal_not_found')),
          ),
        ).pipe(created),
      )
      .handle('applyTip', ({ params, payload }) =>
        CurrentUser.use((userId) =>
          tips.apply(userId, params.id, payload).pipe(Effect.mapError(tipFailure)),
        ).pipe(created),
      ),
  );
}
