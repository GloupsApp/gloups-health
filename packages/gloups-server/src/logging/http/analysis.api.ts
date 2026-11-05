import { coercedDate, positiveUpTo, text, mealSchema } from '@gloups/contracts';
import { Effect, Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { Authenticated } from '../../http/middleware';
import { RequestId, EventStream, QuotaState, created } from '../../http/schemas';
import { MealRefusals, RejectedBody } from '../../http/errors';

const AnalyseText = Schema.Struct({
  requestId: Schema.optionalKey(RequestId),
  text: text(2, 1000),
  eatenAt: Schema.optionalKey(coercedDate),
  source: Schema.Literals(['text', 'voice']).pipe(Schema.withDecodingDefaultKey(Effect.succeed('text' as const))),
});

const AnalysePhoto = Schema.Struct({
  requestId: Schema.optionalKey(RequestId),
  image: text(64),
  mediaType: Schema.Literals(['image/jpeg', 'image/png', 'image/webp']).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed('image/jpeg' as const)),
  ),
  eatenAt: Schema.optionalKey(coercedDate),
  note: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(300))),
  /** What the depth sensor measured, when the phone has one. */
  depth: Schema.optionalKey(
    Schema.Struct({ distanceCm: positiveUpTo(300), frameWidthCm: positiveUpTo(200) }),
  ),
});

export type AnalysePhotoRequest = typeof AnalysePhoto.Type;

export const analysisApi = HttpApiGroup.make('analysis')
  .add(HttpApiEndpoint.post('text', '/analysis/text', { error: MealRefusals, success: created(Schema.Struct({ meal: mealSchema, quota: QuotaState, cached: Schema.Boolean })), payload: AnalyseText }))
  .add(HttpApiEndpoint.post('photoBlocking', '/analysis/photo-blocking', { error: [...MealRefusals, RejectedBody], success: created(Schema.Struct({ meal: mealSchema })), payload: AnalysePhoto }))
  .add(HttpApiEndpoint.post('photo', '/analysis/photo', { error: MealRefusals, success: EventStream, payload: AnalysePhoto }))
  .middleware(Authenticated);
