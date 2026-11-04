import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * Everything the running app needs beyond its modules. Shared with the
 * end-to-end tests so a setting cannot hold in production and be missing under
 * test, or the other way round.
 */
export function configureApp(app: NestExpressApplication): void {
  // A plate photo compressed to 1024px weighs a few hundred kilobytes once
  // base64 encoded, well past the 100kb express allows by default. The photo
  // route caps the decoded image at 4 MB, so this only leaves room for that.
  app.useBodyParser('json', { limit: '8mb' });
  // The reverse proxy runs on this machine: without this every request comes
  // from 127.0.0.1 and one person's requests spend everyone's per-IP limits.
  app.set('trust proxy', 'loopback');
  app.enableShutdownHooks();
}
