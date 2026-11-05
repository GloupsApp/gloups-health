import { Effect, Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import {
  ADULT_AGE,
  activityLevelSchema,
  goalSchema,
  kitchenSchema,
  sexSchema,
  timeZoneSchema,
} from '@gloups/contracts';
import { Authenticated, Throttled } from '../../http/middleware';
import { between, integerBetween, list } from '../../http/schemas';
import { fromZod } from '../../http/zod-bridge';

const Profile = Schema.Struct({
  sex: fromZod(sexSchema),
  birthYear: integerBetween(1920, new Date().getFullYear() - ADULT_AGE),
  heightCm: integerBetween(100, 250),
  weightKg: between(30, 400),
  activityLevel: fromZod(activityLevelSchema),
  goal: fromZod(goalSchema),
  rateKgPerWeek: between(0, 1.5),
  targetWeightKg: Schema.NullOr(between(30, 400)).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** IANA zone from the phone, so a day starts at the person's midnight. */
  timeZone: fromZod(timeZoneSchema).pipe(Schema.withDecodingDefaultKey(Effect.succeed('Europe/Paris'))),
  expecting: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  /** Meals usually gone without; at least one of the three is always eaten. */
  skippedMoments: list(Schema.Literals(['breakfast', 'lunch', 'dinner']), 0, 2).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([])),
  ),
});

export const profileApi = HttpApiGroup.make('profile')
  .add(HttpApiEndpoint.get('me', '/me'))
  /** Heavy to build, so counted per person. */
  .add(
    HttpApiEndpoint.get('export', '/me/export').annotate(Throttled, {
      long: { ttl: 3_600_000, limit: 3, byUser: true },
    }),
  )
  .add(HttpApiEndpoint.delete('forget', '/me'))
  .add(HttpApiEndpoint.put('kitchen', '/kitchen', { payload: fromZod(kitchenSchema) }))
  .add(HttpApiEndpoint.put('save', '/profile', { payload: Profile }))
  .middleware(Authenticated);
