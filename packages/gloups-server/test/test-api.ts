import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Agent } from '../src/ai/agent';
import { startApi } from '../src/app';
import { ConfigProvider } from 'effect';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) throw new Error('Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database.');

export type TestApi = Awaited<ReturnType<typeof startTestApi>>;

export async function startTestApi(
  agent?: Agent['Service'],
  overrides: NodeJS.ProcessEnv = {},
  fetch?: typeof globalThis.fetch,
) {
  const dir = await mkdtemp(join(tmpdir(), 'gloups-e2e-'));
  const env = {
    NODE_ENV: 'test',
    ...overrides,
    DATABASE_URL: databaseUrl,
    BETTER_AUTH_SECRET: 'synthetic-test-secret-of-at-least-32-bytes',
    BETTER_AUTH_URL: 'http://localhost:3000',
    GOOGLE_CLIENT_IDS: 'synthetic-google-client.apps.googleusercontent.com',
    APPLE_AUDIENCES: 'app.gloups.synthetic',
    GLOUPS_PHOTO_DIR: join(dir, 'photos'),
    GLOUPS_CATALOG_DIR: join(dir, 'catalog'),
  };
  try {
    const api = await startApi(ConfigProvider.fromEnvRecord(env), { port: 0, agent, fetch });
    return {
      ...api,
      env,
      async close(cleanup?: () => Promise<void>) {
        try {
          await cleanup?.();
        } finally {
          try {
            await api.close();
          } finally {
            await rm(dir, { recursive: true, force: true });
          }
        }
      },
    };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}
