import { Effect } from 'effect';
import { HttpServerResponse } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { dayKey, type Kitchen } from '@gloups/contracts';
import { GloupsApi } from '../../http/api';
import { BadRequest, Unauthorized } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import type { QuotaState } from '../../shared/domain/quota';
import type { Profiles } from '../application/profiles';
import type { Quota } from '../application/quota';
import type { AccountGone } from '../domain/errors';
import type { ProfileView } from '../domain/profile';
import { readExport } from '../infrastructure/account-export';
import type { Database } from '../../db/database';


export interface MeView {
  tier: 'free' | 'paid';
  profile: ProfileView | null;
  analyses: QuotaState;
  coach: QuotaState;
  kitchen: Kitchen;
}

function accountGone<A, R>(effect: Effect.Effect<A, AccountGone, R>) {
  return Effect.mapError(effect, () => new Unauthorized({ message: 'user_no_longer_exists' }));
}

export function profileRoutes(profile: Profiles['Service'], quota: Quota['Service'], db: Database) {
  return HttpApiBuilder.group(GloupsApi, 'profile', (handlers) =>
    handlers
      .handle('me', () =>
        CurrentUser.use((userId) =>
          Effect.all(
            {
              tier: profile.tier(userId).pipe(accountGone),
              profile: profile.get(userId),
              analyses: quota.peek(userId, new Date()).pipe(accountGone),
              coach: quota.peekCoach(userId, new Date()).pipe(accountGone),
              kitchen: profile.kitchen(userId),
            },
            { concurrency: 'unbounded' },
          ),
        ),
      )
      /** A copy of everything kept, to keep or take elsewhere. */
      .handle('export', () =>
        CurrentUser.use((userId) =>
          Effect.gen(function* () {
            const data = yield* readExport(db, userId).pipe(
              Effect.catch((error) =>
                error._tag === 'AccountGone'
                  ? Effect.fail(new Unauthorized({ message: 'user_no_longer_exists' }))
                  : Effect.die(error),
              ),
            );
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
      .handle('kitchen', ({ payload }) =>
        CurrentUser.use((userId) => profile.saveKitchen(userId, payload).pipe(accountGone)),
      )
      .handle('save', ({ payload }) =>
        CurrentUser.use((userId) =>
          profile.save(userId, payload).pipe(Effect.mapError((error) => new BadRequest({ message: error.reason }))),
        ),
      ),
  );
}
