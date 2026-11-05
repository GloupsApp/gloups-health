import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { hungerLevelSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { QueryText } from '../../http/schemas';
import { fromZod } from '../../http/zod-bridge';

const params = { date: Schema.String };

/** A snack is never missed: only a meal can be said to be skipped. */
const Fasted = Schema.Struct({
  mealType: Schema.Literals(['breakfast', 'lunch', 'dinner']),
  fasted: Schema.Boolean,
});

export const daysApi = HttpApiGroup.make('days')
  .add(
    HttpApiEndpoint.post('hunger', '/days/hunger', {
      payload: Schema.Struct({ level: fromZod(hungerLevelSchema) }),
    }),
  )
  .add(HttpApiEndpoint.post('fasted', '/days/:date/fasted', { params, payload: Fasted }))
  .add(
    HttpApiEndpoint.get('history', '/days', {
      query: {
        before: Schema.optionalKey(QueryText),
        limit: Schema.optionalKey(QueryText),
        q: Schema.optionalKey(QueryText),
      },
    }),
  )
  .add(HttpApiEndpoint.get('day', '/days/:date', { params }))
  .middleware(Authenticated);
