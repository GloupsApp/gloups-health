import { dayKey, usualActivity, USUAL_WINDOW_DAYS, type Kitchen } from '@gloups/contracts';
import { Array as Arr, Context, DateTime, Effect, Layer, String as Str } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import { isPaid } from '../domain/billing';
import { AccountGone, GoalRefused } from '../domain/errors';
import { normalizeKitchen } from '../domain/kitchen';
import {
  fromStored,
  goalRefusal,
  profileView,
  toStored,
  type ProfileInput,
  type ProfileView,
} from '../domain/profile';
import { AccountFiles } from './account-files';
import { ProfileStore, type HealthConsent } from './profile-store';
import { dateAt } from '../../shared/domain/wall-clock';

const DAY_MS = 86_400_000;

export class Profiles extends Context.Service<
  Profiles,
  {
    /**
     * Nothing derived is written down: a stored target goes stale the day a
     * formula moves, and one profile then disagrees with the next.
     */
    save(userId: UserId, input: ProfileInput): Effect.Effect<ProfileView, GoalRefused>;
    get(userId: UserId): Effect.Effect<ProfileView | null>;
    tier(userId: UserId): Effect.Effect<'free' | 'paid', AccountGone>;
    kitchen(userId: UserId): Effect.Effect<Kitchen>;
    saveKitchen(userId: UserId, kitchen: Kitchen): Effect.Effect<Kitchen, AccountGone>;
    healthConsent(userId: UserId): Effect.Effect<HealthConsent | null>;
    /** Dated here rather than by the phone, so the record doesn't depend on its clock. */
    saveHealthConsent(userId: UserId, version: number): Effect.Effect<HealthConsent, AccountGone>;
    /**
     * Everything, at once. Files first, so a failure there still leaves a
     * person whose deletion can be asked for again.
     */
    forget(userId: UserId): Effect.Effect<void>;
  }
>()('@gloups/server/account/application/profiles') {
  static readonly layer = Layer.effect(
    Profiles,
    Effect.gen(function* () {
      const store = yield* ProfileStore;
      const files = yield* AccountFiles;

      const usual = Effect.fnUntraced(function* (userId: UserId, timeZone: string, now: Date) {
        const days = yield* store.activitySince(
          userId,
          dateAt(now.getTime() - (USUAL_WINDOW_DAYS + 1) * DAY_MS),
        );
        return usualActivity(
          Arr.map(days, (day) => ({ date: Str.slice(day.date.toISOString(), 0, 10), activeKcal: day.activeKcal })),
          dayKey(now, timeZone),
        ).usualKcal;
      });

      const save = Effect.fn('Profiles.save')(function* (userId: UserId, input: ProfileInput) {
        const reason = goalRefusal(input);
        if (reason !== null) return yield* GoalRefused.make({ reason });

        const now = yield* DateTime.nowAsDate;
        const data = toStored(input);
        const adjustKcal = yield* store.save(userId, data, now);
        const usualMovingKcal = yield* usual(userId, input.timeZone, now);
        return profileView({ ...input, targetWeightKg: data.targetWeightKg }, usualMovingKcal, adjustKcal, now);
      });

      const get = Effect.fn('Profiles.get')(function* (userId: UserId) {
        const stored = yield* store.find(userId);
        if (stored === undefined) return null;

        const now = yield* DateTime.nowAsDate;
        const usualMovingKcal = yield* usual(userId, stored.timeZone, now);
        return profileView(fromStored(stored), usualMovingKcal, stored.budgetAdjustKcal, now);
      });

      const tier = Effect.fn('Profiles.tier')(function* (userId: UserId) {
        const found = yield* store.tier(userId);
        if (found === undefined) return yield* AccountGone.make({});
        const now = yield* DateTime.nowAsDate;
        return isPaid(found.tier, found.paidUntil, now) ? ('paid' as const) : ('free' as const);
      });

      const kitchen = Effect.fn('Profiles.kitchen')(function* (userId: UserId) {
        return yield* store.kitchen(userId);
      });

      const saveKitchen = Effect.fn('Profiles.saveKitchen')(function* (userId: UserId, input: Kitchen) {
        const tidy = normalizeKitchen(input);
        const saved = yield* store.saveKitchen(userId, tidy);
        if (!saved) return yield* AccountGone.make({});
        return tidy;
      });

      const healthConsent = Effect.fn('Profiles.healthConsent')(function* (userId: UserId) {
        return yield* store.healthConsent(userId);
      });

      const saveHealthConsent = Effect.fn('Profiles.saveHealthConsent')(function* (userId: UserId, version: number) {
        const consent = { version, givenAt: yield* DateTime.nowAsDate };
        const saved = yield* store.saveHealthConsent(userId, consent);
        if (!saved) return yield* AccountGone.make({});
        return consent;
      });

      const forget = Effect.fn('Profiles.forget')(function* (userId: UserId) {
        yield* files.removeAll(userId).pipe(Effect.andThen(store.remove(userId)), Effect.uninterruptible);
      });

      return Profiles.of({ save, get, tier, kitchen, saveKitchen, healthConsent, saveHealthConsent, forget });
    }),
  );
}
