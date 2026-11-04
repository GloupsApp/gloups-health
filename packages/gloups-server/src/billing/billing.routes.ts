import type { RouteRegistrar } from '../http/router';
import type { BillingService } from './billing.service';

export function registerBillingRoutes(routes: RouteRegistrar, billing: BillingService): void {
  routes.public(
    'POST',
    '/billing/webhook',
    ({ headers, body }) => billing.webhook(headers.authorization, body),
    { body: true, status: 200 },
  );
}
