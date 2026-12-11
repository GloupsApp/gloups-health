import { DateTime, Effect, Number as Num, Option, String as Str } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { isoDateSchema, safeParse } from '@gloups/contracts';
import { GloupsApi } from '../../http/api';
import { BadRequest } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { Days } from '../application/days';

export const daysRoutes = HttpApiBuilder.group(
  GloupsApi,
  'days',
  Effect.fnUntraced(function* (handlers) {
    const days = yield* Days;

    return (
      handlers
        /** One evening's answer about the day that is ending. */
        .handle('hunger', ({ payload }) => CurrentUser.use((userId) => days.setHunger(userId, payload.level)))
        /** A meal of that day said to have been skipped, or taken back. */
        .handle('fasted', ({ params, payload }) =>
          CurrentUser.use((userId) => {
            if (!safeParse(isoDateSchema, params.date).success) {
              return Effect.fail(BadRequest.make({ message: 'invalid_body' }));
            }
            return days.setFasted(userId, params.date, payload.mealType, payload.fasted);
          }),
        )
        /**
         * The journal beyond today, newest first. Paged rather than by day so
         * scrolling back does not mean one request per empty day.
         */
        .handle('history', ({ query }) =>
          CurrentUser.use((userId) => {
            const parsed = query.before === undefined ? undefined : DateTime.make(query.before);
            if (parsed !== undefined && Option.isNone(parsed)) {
              return Effect.fail(BadRequest.make({ message: 'invalid_cursor' }));
            }
            const cursor = parsed === undefined ? undefined : DateTime.toDateUtc(parsed.value);
            const needle = query.q === undefined ? '' : Str.trim(query.q);
            return days.history(userId, {
              before: cursor,
              limit: Num.clamp(Number(query.limit ?? '30') || 30, { minimum: 10, maximum: 100 }),
              query: needle.length < 2 ? undefined : needle,
            });
          }),
        )
        .handle('day', ({ params }) =>
          CurrentUser.use((userId) => {
            if (!safeParse(isoDateSchema, params.date).success) {
              return Effect.fail(BadRequest.make({ message: 'invalid_date' }));
            }
            return days.getDay(userId, params.date);
          }),
        )
    );
  }),
);
