import { Effect } from 'effect';
import { HttpServerResponse } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { dayKey, type Kitchen } from '@gloups/contracts';
import { GloupsApi } from '../../http/api';
import { BadRequestException, UnauthorizedException } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { ok } from '../../http/request';
import type { Profiles } from '../application/profiles';
import type { AccountGone } from '../domain/errors';
import type { ProfileView } from '../domain/profile';
import { readExport } from '../infrastructure/account-export';
import type { Database } from '../../db/database';
import type { QuotaService, QuotaState } from './quota';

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

export function profileRoutes(profile: Profiles['Service'], quota: QuotaService, db: Database) {
  return HttpApiBuilder.group(GloupsApi, 'profile', (handlers) =>
    handlers
      .handle('me', () =>
        CurrentUser.use((userId) =>
          Effect.all(
            {
              tier: profile.tier(userId).pipe(accountGone),
              profile: profile.get(userId),
              analyses: quota.peek(userId),
              coach: quota.peekCoach(userId),
              kitchen: profile.kitchen(userId),
            },
            { concurrency: 'unbounded' },
          ),
        ).pipe(ok),
      )
      /** A copy of everything kept, to keep or take elsewhere. */
      .handle('export', () =>
        CurrentUser.use((userId) =>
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
        ),
      )
      /**
       * Everything, at once: the row cascades to meals, weights and tokens, and
       * the photos go with it.
       */
      .handle('forget', () => CurrentUser.use((userId) => profile.forget(userId)).pipe(Effect.asVoid))
      .handle('kitchen', ({ payload }) =>
        CurrentUser.use((userId) => profile.saveKitchen(userId, payload).pipe(accountGone)).pipe(ok),
      )
      .handle('save', ({ payload }) =>
        CurrentUser.use((userId) =>
          profile.save(userId, payload).pipe(Effect.mapError((error) => new BadRequestException(error.reason))),
        ).pipe(ok),
      ),
  );
}
