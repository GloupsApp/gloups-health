import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { recoverSchema, text, recoveryCodeSchema } from '@gloups/contracts';
import { Authenticated, Public, Throttled } from '../../http/middleware';
import { created } from '../../http/schemas';

const Tokens = Schema.Struct({ accessToken: Schema.String, refreshToken: Schema.String });

const SignedIn = Schema.Struct({ ...Tokens.fields, userId: Schema.String });

export const authApi = HttpApiGroup.make('auth')
  .add(
    HttpApiEndpoint.post('anonymous', '/auth/anonymous', { success: created(SignedIn),
      payload: Schema.Struct({ installationId: text(8, 128) }),
    })
      .annotate(Throttled, { short: { ttl: 60_000, limit: 5 } })
      .middleware(Public),
  )
  /** Unauthenticated and guessable in principle, so held far tighter than sign-in. */
  .add(
    HttpApiEndpoint.post('recover', '/auth/recover', { success: created(SignedIn), payload: recoverSchema })
      .annotate(Throttled, {
        short: { ttl: 60_000, limit: 5 },
        long: { ttl: 3_600_000, limit: 20 },
      })
      .middleware(Public),
  )
  .add(
    HttpApiEndpoint.post('refresh', '/auth/refresh', { success: created(Tokens),
      payload: Schema.Struct({ refreshToken: text(16) }),
    }).middleware(Public),
  )
  .add(HttpApiEndpoint.post('recoveryCode', '/me/recovery-code', { success: created(recoveryCodeSchema) }).middleware(Authenticated));
