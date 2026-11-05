import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import {
  tipActionSchema,
  text,
  coachPlateSchema,
  leverSchema,
  mealSchema,
  mealTipSchema,
  list,
} from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { EventStream, QuotaState, created } from '../../http/schemas';
import { BadRequestBody, NotFoundBody, UpstreamRefusals } from '../../http/errors';

const params = { id: Schema.String };

const CoachMeal = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  totalKcal: Schema.Finite,
  action: Schema.Literals(['logged', 'fixed', 'removed']),
  /** Set on an addition taken back out of the journal since. */
  undone: Schema.optional(Schema.Boolean),
});

const Thread = Schema.Struct({
  messages: list(
    Schema.Struct({
      id: Schema.String,
      role: Schema.String,
      content: Schema.String,
      createdAt: Schema.Date,
      meals: list(CoachMeal),
      plate: Schema.NullOr(coachPlateSchema),
    }),
  ),
  lever: Schema.NullOr(leverSchema),
  quota: QuotaState,
});

export const coachApi = HttpApiGroup.make('coach')
  .add(HttpApiEndpoint.get('messages', '/coach/messages', { error: UpstreamRefusals, success: Thread }))
  .add(HttpApiEndpoint.delete('clear', '/coach/messages'))
  .add(HttpApiEndpoint.post('plate', '/coach/messages/:id/plate', { error: [NotFoundBody, ...UpstreamRefusals], success: created(Schema.Struct({ meal: CoachMeal })), params }))
  .add(
    HttpApiEndpoint.post('ask', '/coach/messages', { error: [NotFoundBody, ...UpstreamRefusals], success: EventStream,
      payload: Schema.Struct({ text: text(2, 500) }),
    }),
  )
  .add(HttpApiEndpoint.post('tips', '/meals/:id/tips', { error: NotFoundBody, success: created(Schema.Struct({ tips: list(mealTipSchema) })), params }))
  .add(HttpApiEndpoint.post('applyTip', '/meals/:id/tips/apply', { error: [BadRequestBody, ...UpstreamRefusals], success: created(mealSchema), params, payload: tipActionSchema }))
  .middleware(Authenticated);
