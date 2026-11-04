import { Effect } from 'effect';
import { BadRequestException } from '../http/errors';
import { tipActionSchema } from '@mioum/contracts';
import type { TipsService } from './tips.service';
import type { RouteRegistrar } from '../http/router';

export function registerTipsRoutes(routes: RouteRegistrar, tips: TipsService): void {
  routes.authenticated('POST', '/meals/:id/tips', ({ userId, param }) =>
    Effect.map(tips.suggest(userId, param('id')), (tips) => ({ tips })),
  );

  routes.authenticated(
    'POST',
    '/meals/:id/tips/apply',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = tipActionSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return tips.apply(userId, id, parsed.data);
    },
    { body: true },
  );
}
