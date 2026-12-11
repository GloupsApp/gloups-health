import { DateTime, Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { Quota } from '../../account/application/quota';
import { event, eventStream } from '../../ai/sse';
import { GloupsApi } from '../../http/api';
import { BadRequest, type Forbidden, NotFound, type Unauthorized, type Unavailable } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { refuseUpstream } from '../../http/upstream';
import { RequestLanguage } from '../../shared/domain/language';
import { Coach } from '../application/coach';
import type { PlateNotFound } from '../application/coach';
import type { CoachUpstream } from '../application/coach-ports';
import type { TipUpstream } from '../application/tip-ports';
import { Tips } from '../application/tips';
import type { InvalidTipAction } from '../domain/tips';

/** The one place a coach failure takes on an HTTP shape. */
function refuseCoach(
  error: CoachUpstream | PlateNotFound,
): Effect.Effect<never, Forbidden | NotFound | Unauthorized | Unavailable> {
  return error._tag === 'CoachUpstream'
    ? refuseUpstream(error.cause)
    : Effect.fail(NotFound.make({ message: 'plate_not_found' }));
}

function refuseTip(
  error: InvalidTipAction | TipUpstream,
): Effect.Effect<never, BadRequest | Forbidden | Unauthorized | Unavailable> {
  return error._tag === 'TipUpstream'
    ? refuseUpstream(error.cause)
    : Effect.fail(BadRequest.make({ message: 'invalid_action' }));
}

export const coachRoutes = HttpApiBuilder.group(
  GloupsApi,
  'coach',
  Effect.fnUntraced(function* (handlers) {
    const coach = yield* Coach;
    const tips = yield* Tips;
    const quota = yield* Quota;

    return (
      handlers
        .handle('messages', () =>
          CurrentUser.use((userId) =>
            Effect.flatMap(DateTime.nowAsDate, (now) =>
              Effect.all(
                {
                  messages: coach.history(userId),
                  lever: coach.lever(userId),
                  quota: quota.peekCoach(userId, now).pipe(Effect.catch(refuseUpstream)),
                },
                { concurrency: 'unbounded' },
              ),
            ),
          ),
        )
        .handle('clear', () => CurrentUser.use((userId) => coach.clear(userId)).pipe(Effect.asVoid))
        /** Notes the plate an answer portioned out, through the same analysis as a typed meal. */
        .handle('plate', ({ params }) =>
          CurrentUser.use((userId) =>
            RequestLanguage.use((language) =>
              coach.notePlate(userId, params.id, language).pipe(
                Effect.map((meal) => ({ meal })),
                Effect.catch(refuseCoach),
              ),
            ),
          ),
        )
        /** Server-sent events: the answer is read as it is written. */
        .handle('ask', ({ payload }) =>
          CurrentUser.use((userId) =>
            RequestLanguage.use((language) =>
              eventStream(
                (send) =>
                  Effect.gen(function* () {
                    const reply = yield* coach
                      .ask(userId, payload.text, language, (value) => {
                        if (value === null) return send(event('reset', {}));
                        if (typeof value === 'string') return send(event('delta', { text: value }));
                        return send(event('status', value));
                      })
                      .pipe(Effect.catch(refuseCoach));
                    yield* send(event('done', reply));
                  }),
                { preflight: 'forward' },
              ),
            ),
          ),
        )
        .handle('tips', ({ params }) =>
          CurrentUser.use((userId) =>
            RequestLanguage.use((language) =>
              tips.suggest(userId, params.id, language).pipe(
                Effect.mapBoth({
                  onSuccess: (list) => ({ tips: list }),
                  onFailure: () => NotFound.make({ message: 'meal_not_found' }),
                }),
              ),
            ),
          ),
        )
        .handle('applyTip', ({ params, payload }) =>
          CurrentUser.use((userId) => tips.apply(userId, params.id, payload).pipe(Effect.catch(refuseTip))),
        )
    );
  }),
);
