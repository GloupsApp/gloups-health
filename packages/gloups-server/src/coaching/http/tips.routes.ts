import { Effect } from 'effect';
import { BadRequestException, NotFoundException } from '../../http/errors';
import { tipActionSchema } from '@gloups/contracts';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { TipUpstream } from '../application/tip-ports';
import type { Tips } from '../application/tips';
import type { InvalidTipAction } from '../domain/tips';

function httpFailure(error: InvalidTipAction | TipUpstream): Error {
  return error._tag === 'TipUpstream' ? error.cause : new BadRequestException('invalid_action');
}

export function registerTipsRoutes(routes: RouteRegistrar, tips: Tips['Service']): void {
  routes.authenticated('POST', '/meals/:id/tips', ({ userId, param }) =>
    tips.suggest(UserId.make(userId), param('id')).pipe(
      Effect.map((list) => ({ tips: list })),
      Effect.mapError(() => new NotFoundException('meal_not_found')),
    ),
  );

  routes.authenticated(
    'POST',
    '/meals/:id/tips/apply',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = tipActionSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return tips.apply(UserId.make(userId), id, parsed.data).pipe(Effect.mapError(httpFailure));
    },
    { body: true },
  );
}
