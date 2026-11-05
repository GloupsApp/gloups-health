import { Effect } from 'effect';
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
              return Effect.fail(new BadRequest({ message: 'invalid_body' }));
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
            const cursor = query.before === undefined ? undefined : new Date(query.before);
            if (cursor !== undefined && Number.isNaN(cursor.getTime())) {
              return Effect.fail(new BadRequest({ message: 'invalid_cursor' }));
            }
            const needle = query.q?.trim() ?? '';
            return days.history(userId, {
              before: cursor,
              limit: Math.min(100, Math.max(10, Number(query.limit ?? '30') || 30)),
              query: needle.length < 2 ? undefined : needle,
            });
          }),
        )
        .handle('day', ({ params }) =>
          CurrentUser.use((userId) => {
            if (!safeParse(isoDateSchema, params.date).success) {
              return Effect.fail(new BadRequest({ message: 'invalid_date' }));
            }
            return days.getDay(userId, params.date);
          }),
        )
    );
  }),
);
