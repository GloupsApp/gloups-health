import { DateTime, Effect } from 'effect';
import { HttpServerResponse } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { dayKey, type Kitchen } from '@gloups/contracts';
import { GloupsApi } from '../../http/api';
import { BadRequest, Unauthorized } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import type { QuotaState } from '../../shared/domain/quota';
import { AccountExport } from '../application/account-export';
import type { HealthConsent } from '../application/profile-store';
import { Profiles } from '../application/profiles';
import { Quota } from '../application/quota';
import type { AccountGone } from '../domain/errors';
import type { ProfileView } from '../domain/profile';

export interface MeView {
  tier: 'free' | 'paid';
  profile: ProfileView | null;
  analyses: QuotaState;
  coach: QuotaState;
  kitchen: Kitchen;
  healthConsent: HealthConsent | null;
}

function accountGone<A, R>(effect: Effect.Effect<A, AccountGone, R>) {
  return Effect.mapError(effect, () => Unauthorized.make({ message: 'user_no_longer_exists' }));
}

export const profileRoutes = HttpApiBuilder.group(
  GloupsApi,
  'profile',
  Effect.fnUntraced(function* (handlers) {
    const profile = yield* Profiles;
    const quota = yield* Quota;
    const exports = yield* AccountExport;

    return (
      handlers
        .handle('me', () =>
          CurrentUser.use((userId) =>
            Effect.flatMap(DateTime.nowAsDate, (now) =>
              Effect.all(
                {
                  tier: profile.tier(userId).pipe(accountGone),
                  profile: profile.get(userId),
                  analyses: quota.peek(userId, now).pipe(accountGone),
                  coach: quota.peekCoach(userId, now).pipe(accountGone),
                  kitchen: profile.kitchen(userId),
                  healthConsent: profile.healthConsent(userId),
                },
                { concurrency: 'unbounded' },
              ),
            ),
          ),
        )
        /** A copy of everything kept, to keep or take elsewhere. */
        .handle('export', () =>
          CurrentUser.use((userId) =>
            Effect.gen(function* () {
              const data = yield* exports.read(userId).pipe(accountGone);
              const day = dayKey(data.exportedAt, data.profile?.timeZone ?? 'Europe/Paris');
              return HttpServerResponse.jsonUnsafe(data, {
                headers: {
                  'content-disposition': `attachment; filename="gloups-export-${day}.json"`,
                  'cache-control': 'no-store',
                },
              });
            }),
          ),
        )
        /**
         * Everything, at once: the row cascades to meals, weights and tokens, and
         * the photos go with it.
         */
        .handle('forget', () => CurrentUser.use((userId) => profile.forget(userId)).pipe(Effect.asVoid))
        .handle('healthConsent', ({ payload }) =>
          CurrentUser.use((userId) => profile.saveHealthConsent(userId, payload.version).pipe(accountGone)),
        )
        .handle('kitchen', ({ payload }) =>
          CurrentUser.use((userId) => profile.saveKitchen(userId, payload).pipe(accountGone)),
        )
        .handle('save', ({ payload }) =>
          CurrentUser.use((userId) =>
            profile
              .save(userId, payload)
              .pipe(Effect.mapError((error) => BadRequest.make({ message: error.reason }))),
          ),
        )
    );
  }),
);
