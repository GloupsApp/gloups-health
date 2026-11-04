import { Effect } from 'effect';
import { BadRequestException } from '../http/errors';
import { z } from 'zod';
import { recoverSchema } from '@mioum/contracts';
import type { AuthService } from './auth.service';
import type { RouteRegistrar } from '../http/router';

const anonymousSchema = z.object({
  installationId: z.string().min(8).max(128),
});

const refreshSchema = z.object({ refreshToken: z.string().min(16) });

export function registerAuthRoutes(routes: RouteRegistrar, auth: AuthService): void {
  routes.public(
    'POST',
    '/auth/anonymous',
    ({ body }) => {
      const parsed = anonymousSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return auth.signInAnonymously(parsed.data.installationId);
    },
    { body: true, throttle: { short: { ttl: 60_000, limit: 5 } } },
  );

  /** Unauthenticated and guessable in principle, so held far tighter than sign-in. */
  routes.public(
    'POST',
    '/auth/recover',
    ({ body }) => {
      const parsed = recoverSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return auth.recover(parsed.data.code, parsed.data.installationId);
    },
    {
      body: true,
      throttle: {
        short: { ttl: 60_000, limit: 5 },
        long: { ttl: 3_600_000, limit: 20 },
      },
    },
  );

  routes.public(
    'POST',
    '/auth/refresh',
    ({ body }) => {
      const parsed = refreshSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return auth.rotate(parsed.data.refreshToken);
    },
    { body: true },
  );

  routes.authenticated('POST', '/me/recovery-code', ({ userId }) =>
    Effect.gen(function* () {
      return { code: yield* auth.createRecoveryCode(userId) };
    }),
  );
}
