import { Effect } from 'effect';
import { BadRequestException } from '../http/errors';
import { HttpServerResponse } from 'effect/http';
import { z } from 'zod';
import {
  ADULT_AGE,
  activityLevelSchema,
  dayKey,
  goalSchema,
  kitchenSchema,
  type Kitchen,
  lowestHealthyKg,
  sexSchema,
  timeZoneSchema,
} from '@mioum/contracts';
import type { ProfileService, ProfileView } from './profile.service';
import type { QuotaService, QuotaState } from '../quota/quota.service';
import type { PhotoStorageService } from '../analysis/photo-storage.service';
import type { RouteRegistrar } from '../http/router';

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

export function registerProfileRoutes(
  routes: RouteRegistrar,
  profile: ProfileService,
  quota: QuotaService,
  photos: PhotoStorageService,
): void {
  routes.authenticated('GET', '/me', ({ userId }) =>
    Effect.gen(function* () {
      const [tier, view, analyses, coach, kitchen] = yield* Effect.all(
        [
          profile.tier(userId),
          profile.get(userId),
          quota.peek(userId),
          quota.peekCoach(userId),
          profile.kitchen(userId),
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
        const data = yield* profile.export(userId);
        const day = dayKey(data.exportedAt, data.profile?.timeZone ?? 'Europe/Paris');
        return HttpServerResponse.jsonUnsafe(data, {
          headers: {
            'content-disposition': `attachment; filename="mioum-export-${day}.json"`,
            'cache-control': 'no-store',
          },
        });
      }),
    { throttle: { long: { ttl: 3_600_000, limit: 3, byUser: true } } },
  );

  /**
   * Everything, at once: the row cascades to meals, weights and tokens, and
   * the photos go with it. Files first, so a failure there still leaves a
   * person whose deletion can be asked for again.
   */
  routes.authenticated(
    'DELETE',
    '/me',
    ({ userId }) =>
      Effect.gen(function* () {
        yield* photos.removeAll(userId);
        yield* profile.forget(userId);
      }).pipe(Effect.uninterruptible),
    { status: 204 },
  );

  routes.authenticated(
    'PUT',
    '/kitchen',
    ({ userId, body }) =>
      Effect.gen(function* () {
        const parsed = kitchenSchema.safeParse(body);
        if (!parsed.success) return yield* Effect.fail(new BadRequestException('invalid_body'));
        const kitchen = {
          ...parsed.data,
          equipment: [...new Set(parsed.data.equipment)],
          allergies: [...new Set(parsed.data.allergies)],
          dislikes: parsed.data.dislikes.trim(),
          pantry: [...new Set(parsed.data.pantry.map((one) => one.toLowerCase()))],
        };
        yield* profile.saveKitchen(userId, kitchen);
        return kitchen;
      }),
    { body: true },
  );

  routes.authenticated(
    'PUT',
    '/profile',
    ({ userId, body }) => {
      const parsed = profileSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      // Losing weight from an already low weight, or towards one, is not a goal
      // this app will compute a deficit for.
      const floor = lowestHealthyKg(parsed.data.heightCm);
      if (
        parsed.data.goal === 'lose' &&
        (parsed.data.weightKg < floor ||
          (parsed.data.targetWeightKg !== null && parsed.data.targetWeightKg < floor))
      ) {
        return Effect.fail(new BadRequestException('underweight'));
      }
      // A pregnancy or a baby at the breast needs more, never less.
      if (parsed.data.goal === 'lose' && parsed.data.expecting) {
        return Effect.fail(new BadRequestException('expecting'));
      }
      return profile.save(userId, parsed.data);
    },
    { body: true },
  );
}
