import { Effect, Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import {
  ADULT_AGE,
  activityLevelSchema,
  goalSchema,
  mealTypeSchema,
  kitchenSchema,
  sexSchema,
  timeZoneSchema,
  ageFromBirthYear,
  between,
  integerAtLeast,
  integerBetween,
  list,
} from '@gloups/contracts';
import { Authenticated, Throttled } from '../../http/middleware';
import { QuotaState } from '../../http/schemas';
import { BadRequestBody, UnauthorizedBody } from '../../http/errors';

export const Profile = Schema.Struct({
  sex: sexSchema,
  // Asked of the clock each time: while a Worker loads, Cloudflare says it is 1970.
  birthYear: integerAtLeast(1920).check(
    Schema.makeFilter((year) => ageFromBirthYear(year) >= ADULT_AGE, { message: 'not_an_adult' }),
  ),
  heightCm: integerBetween(100, 250),
  weightKg: between(30, 400),
  activityLevel: activityLevelSchema,
  goal: goalSchema,
  rateKgPerWeek: between(0, 1.5),
  targetWeightKg: Schema.NullOr(between(30, 400)).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** IANA zone from the phone, so a day starts at the person's midnight. */
  timeZone: timeZoneSchema.pipe(Schema.withDecodingDefaultKey(Effect.succeed('Europe/Paris'))),
  expecting: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  /** Meals usually gone without; at least one of the three is always eaten. */
  skippedMoments: list(Schema.Literals(['breakfast', 'lunch', 'dinner']), { max: 2 }).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([])),
  ),
});

const ProfileView = Schema.Struct({
  sex: sexSchema,
  birthYear: Schema.Finite,
  heightCm: Schema.Finite,
  weightKg: Schema.Finite,
  activityLevel: activityLevelSchema,
  goal: goalSchema,
  rateKgPerWeek: Schema.Finite,
  targetWeightKg: Schema.NullOr(Schema.Finite),
  timeZone: Schema.String,
  expecting: Schema.Boolean,
  skippedMoments: list(mealTypeSchema),
  baseBudgetKcal: Schema.Finite,
  proteinTargetG: Schema.Finite,
  carbTargetG: Schema.Finite,
  fatTargetG: Schema.Finite,
  fiberTargetG: Schema.Finite,
  maintenanceKcal: Schema.Finite,
  safeRateKgPerWeek: Schema.Finite,
  usualMovingKcal: Schema.NullOr(Schema.Finite),
  adjustKcal: Schema.Finite,
});

const HealthConsent = Schema.Struct({ version: Schema.Finite, givenAt: Schema.Date });

const Me = Schema.Struct({
  tier: Schema.Literals(['free', 'paid']),
  profile: Schema.NullOr(ProfileView),
  analyses: QuotaState,
  coach: QuotaState,
  kitchen: kitchenSchema,
  healthConsent: Schema.NullOr(HealthConsent),
});

export const profileApi = HttpApiGroup.make('profile')
  .add(HttpApiEndpoint.get('me', '/me', { error: UnauthorizedBody, success: Me }))
  /** Heavy to build, so counted per person. */
  .add(
    HttpApiEndpoint.get('export', '/me/export', { error: UnauthorizedBody, success: Schema.Unknown }).annotate(Throttled, {
      long: { ttl: 3_600_000, limit: 3, byUser: true },
    }),
  )
  .add(HttpApiEndpoint.delete('forget', '/me'))
  .add(
    HttpApiEndpoint.put('healthConsent', '/me/health-consent', {
      error: UnauthorizedBody,
      success: HealthConsent,
      payload: Schema.Struct({ version: integerBetween(1, 1000) }),
    }),
  )
  .add(HttpApiEndpoint.put('kitchen', '/kitchen', { error: UnauthorizedBody, success: kitchenSchema, payload: kitchenSchema }))
  .add(HttpApiEndpoint.put('save', '/profile', { error: BadRequestBody, success: ProfileView, payload: Profile }))
  .middleware(Authenticated);
