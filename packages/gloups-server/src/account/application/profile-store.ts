import type { Kitchen } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type { StoredProfile, toStored } from '../domain/profile';

export interface HealthConsent {
  version: number;
  givenAt: Date;
}

/** Where profiles and kitchens are kept. */
export class ProfileStore extends Context.Service<
  ProfileStore,
  {
    /**
     * Keeps the profile. A typed weight is a reading, the latest one, so the
     * profile and the curve read the same figure; an unchanged one is no new
     * reading. Answers the fortnight reviews' correction.
     */
    save(userId: UserId, data: ReturnType<typeof toStored>, now: Date): Effect.Effect<number>;
    find(userId: UserId): Effect.Effect<(StoredProfile & { budgetAdjustKcal: number }) | undefined>;
    /** Answers undefined when the account is gone. */
    tier(userId: UserId): Effect.Effect<{ tier: string; paidUntil: Date | null } | undefined>;
    kitchen(userId: UserId): Effect.Effect<Kitchen>;
    /** Answers whether the account exists. */
    saveKitchen(userId: UserId, kitchen: Kitchen): Effect.Effect<boolean>;
    healthConsent(userId: UserId): Effect.Effect<HealthConsent | null>;
    /** Answers whether the account exists. */
    saveHealthConsent(userId: UserId, consent: HealthConsent): Effect.Effect<boolean>;
    /** The watch's recent days, for the person's usual activity. */
    activitySince(userId: UserId, since: Date): Effect.Effect<{ date: Date; activeKcal: number }[]>;
    /** The row cascades to meals, weights and tokens. */
    remove(userId: UserId): Effect.Effect<void>;
  }
>()('@gloups/server/account/application/profile-store/ProfileStore') {}
