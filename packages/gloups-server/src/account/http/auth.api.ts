import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { recoverSchema } from '@gloups/contracts';
import { Authenticated, Public, Throttled } from '../../http/middleware';
import { text } from '../../http/schemas';
import { fromZod } from '../../http/zod-bridge';

export const authApi = HttpApiGroup.make('auth')
  .add(
    HttpApiEndpoint.post('anonymous', '/auth/anonymous', {
      payload: Schema.Struct({ installationId: text(8, 128) }),
    })
      .annotate(Throttled, { short: { ttl: 60_000, limit: 5 } })
      .middleware(Public),
  )
  /** Unauthenticated and guessable in principle, so held far tighter than sign-in. */
  .add(
    HttpApiEndpoint.post('recover', '/auth/recover', { payload: fromZod(recoverSchema) })
      .annotate(Throttled, {
        short: { ttl: 60_000, limit: 5 },
        long: { ttl: 3_600_000, limit: 20 },
      })
      .middleware(Public),
  )
  .add(
    HttpApiEndpoint.post('refresh', '/auth/refresh', {
      payload: Schema.Struct({ refreshToken: text(16) }),
    }).middleware(Public),
  )
  .add(HttpApiEndpoint.post('recoveryCode', '/me/recovery-code').middleware(Authenticated));
