import { BadRequestException } from '../http/errors';
import { tipActionSchema } from '@mioum/contracts';
import type { TipsService } from './tips.service';
import type { RouteRegistrar } from '../http/router';

export function registerTipsRoutes(routes: RouteRegistrar, tips: TipsService): void {
  routes.authenticated('POST', '/meals/:id/tips', async ({ userId, param }) => {
    const id = param('id');
    return { tips: await tips.suggest(userId, id) };
  });

  routes.authenticated(
    'POST',
    '/meals/:id/tips/apply',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = tipActionSchema.safeParse(body);
      if (!parsed.success) throw new BadRequestException('invalid_body');
      return tips.apply(userId, id, parsed.data);
    },
    { body: true },
  );
}
