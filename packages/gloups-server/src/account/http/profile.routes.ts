import { Effect } from 'effect';
import { BadRequestException, UnauthorizedException } from '../../http/errors';
import { HttpServerResponse } from 'effect/http';
import { z } from 'zod';
import {
  ADULT_AGE,
  activityLevelSchema,
  dayKey,
  goalSchema,
  kitchenSchema,
  type Kitchen,
  sexSchema,
  timeZoneSchema,
} from '@gloups/contracts';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { Profiles } from '../application/profiles';
import type { AccountGone } from '../domain/errors';
import type { ProfileView } from '../domain/profile';
import { readExport } from '../infrastructure/account-export';
import type { Database } from '../../db/database';
import type { QuotaService, QuotaState } from './quota';

const profileSchema = z.object({
  sex: sexSchema,
  birthYear: z
    .number()
    .int()
    .min(1920)
    .max(new Date().getFullYear() - ADULT_AGE),
  heightCm: z.number().int().min(100).max(250),
  weightKg: z.number().min(30).max(400),
  activityLevel: activityLevelSchema,
  goal: goalSchema,
  rateKgPerWeek: z.number().min(0).max(1.5),
  targetWeightKg: z.number().min(30).max(400).nullable().default(null),
  /** IANA zone from the phone, so a day starts at the person's midnight. */
  timeZone: timeZoneSchema.default('Europe/Paris'),
  expecting: z.boolean().default(false),
  /** Meals usually gone without; at least one of the three is always eaten. */
  skippedMoments: z
    .array(z.enum(['breakfast', 'lunch', 'dinner']))
    .max(2)
    .default([]),
});

export interface MeView {
  tier: 'free' | 'paid';
  profile: ProfileView | null;
  analyses: QuotaState;
  coach: QuotaState;
  kitchen: Kitchen;
}

function accountGone<A, R>(effect: Effect.Effect<A, AccountGone, R>) {
  return Effect.mapError(effect, () => new UnauthorizedException('user_no_longer_exists'));
}

export function registerProfileRoutes(
  routes: RouteRegistrar,
  profile: Profiles['Service'],
  quota: QuotaService,
  db: Database,
): void {
  routes.authenticated('GET', '/me', ({ userId }) =>
    Effect.gen(function* () {
      const [tier, view, analyses, coach, kitchen] = yield* Effect.all(
        [
          profile.tier(UserId.make(userId)).pipe(accountGone),
          profile.get(UserId.make(userId)),
          quota.peek(userId),
          quota.peekCoach(userId),
          profile.kitchen(UserId.make(userId)),
        ],
        { concurrency: 'unbounded' },
      );

      return {
        tier,
        profile: view,
        analyses,
        coach,
        kitchen,
      };
    }),
  );

  /** A copy of everything kept, to keep or take elsewhere. Heavy to build, so counted per person. */
  routes.authenticated(
    'GET',
    '/me/export',
    ({ userId }) =>
      Effect.gen(function* () {
        const data = yield* readExport(db, userId);
        const day = dayKey(data.exportedAt, data.profile?.timeZone ?? 'Europe/Paris');
        return HttpServerResponse.jsonUnsafe(data, {
          headers: {
            'content-disposition': `attachment; filename="gloups-export-${day}.json"`,
            'cache-control': 'no-store',
          },
        });
      }),
    { throttle: { long: { ttl: 3_600_000, limit: 3, byUser: true } } },
  );

  /**
   * Everything, at once: the row cascades to meals, weights and tokens, and
   * the photos go with it.
   */
  routes.authenticated(
    'DELETE',
    '/me',
    ({ userId }) => profile.forget(UserId.make(userId)),
    { status: 204 },
  );

  routes.authenticated(
    'PUT',
    '/kitchen',
    ({ userId, body }) =>
      Effect.gen(function* () {
        const parsed = kitchenSchema.safeParse(body);
        if (!parsed.success) return yield* Effect.fail(new BadRequestException('invalid_body'));
        return yield* profile.saveKitchen(UserId.make(userId), parsed.data).pipe(accountGone);
      }),
    { body: true },
  );

  routes.authenticated(
    'PUT',
    '/profile',
    ({ userId, body }) => {
      const parsed = profileSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return profile
        .save(UserId.make(userId), parsed.data)
        .pipe(Effect.mapError((error) => new BadRequestException(error.reason)));
    },
    { body: true },
  );
}
