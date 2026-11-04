import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Agent } from '../src/ai/agent.service';
import { startApi } from '../src/app';
import { ConfigService } from '../src/config';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) throw new Error('Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database.');

export type TestApi = Awaited<ReturnType<typeof startTestApi>>;

export async function startTestApi(agent?: Agent) {
  const dir = await mkdtemp(join(tmpdir(), 'mioum-e2e-'));
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    JWT_SECRET: 'synthetic-test-secret',
    MIOUM_PHOTO_DIR: join(dir, 'photos'),
    MIOUM_CATALOG_DIR: join(dir, 'catalog'),
  };
  const config = new ConfigService(env);
  try {
    const api = await startApi(config, { port: 0, agent });
    return {
      ...api,
      config,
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
