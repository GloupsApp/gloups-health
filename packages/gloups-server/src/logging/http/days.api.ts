import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from 'effect/http-api';
import { hungerLevelSchema, daySummarySchema, mealSchema, list } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { QueryText } from '../../http/schemas';
import { BadRequestBody } from '../../http/errors';

const params = { date: Schema.String };

/** A snack is never missed: only a meal can be said to be skipped. */
const Fasted = Schema.Struct({
  mealType: Schema.Literals(['breakfast', 'lunch', 'dinner']),
  fasted: Schema.Boolean,
});

const History = Schema.Struct({
  meals: list(mealSchema),
  nextBefore: Schema.NullOr(Schema.String),
  objectives: Schema.Record(Schema.String, Schema.Finite),
});

export const daysApi = HttpApiGroup.make('days')
  .add(
    HttpApiEndpoint.post('hunger', '/days/hunger', { success: HttpApiSchema.NoContent,
      payload: Schema.Struct({ level: hungerLevelSchema }),
    }),
  )
  .add(HttpApiEndpoint.post('fasted', '/days/:date/fasted', { error: BadRequestBody, success: HttpApiSchema.NoContent, params, payload: Fasted }))
  .add(
    HttpApiEndpoint.get('history', '/days', { error: BadRequestBody, success: History,
      query: {
        before: Schema.optionalKey(QueryText),
        limit: Schema.optionalKey(QueryText),
        q: Schema.optionalKey(QueryText),
      },
    }),
  )
  .add(HttpApiEndpoint.get('day', '/days/:date', { error: BadRequestBody, success: daySummarySchema, params }))
  .middleware(Authenticated);
