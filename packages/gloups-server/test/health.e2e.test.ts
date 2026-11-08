import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { ConfigProvider } from 'effect';
import { startApi } from '../src/app';
import { startTestApi, type TestApi } from './test-api';
import { request } from './http';

describe('health', () => {
  let app: TestApi;

  beforeAll(async () => {
    app = await startTestApi();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('answers on GET /health', async () => {
    const response = await request(app.url).get('/health').expect(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it.each([
    { mode: 'default TLS negotiation', query: '', firstPacket: 80_877_103 },
    { mode: 'TLS disabled', query: '?sslmode=disable', firstPacket: 196_608 },
  ])('checks the database at startup with $mode', async ({ query, firstPacket }) => {
    let received = Buffer.alloc(0);
    const database = Bun.listen({
      hostname: '127.0.0.1',
      port: 0,
      socket: {
        data(socket, bytes) {
          received = Buffer.concat([received, bytes]);
          if (received.length >= 8) socket.terminate();
        },
      },
    });

    try {
      const provider = ConfigProvider.fromEnvRecord({
        NODE_ENV: 'test',
        DATABASE_URL: `postgres://synthetic:synthetic@127.0.0.1:${database.port}/synthetic${query}`,
        BETTER_AUTH_SECRET: 'synthetic-test-secret-of-at-least-32-bytes',
        BETTER_AUTH_URL: 'http://localhost:3000',
      });
      const started = await startApi(provider, { port: 0 }).then(
        async (server) => {
          await server.close();
          return true;
        },
        () => false,
      );

      expect(started).toBe(false);
      expect(received.readUInt32BE(4)).toBe(firstPacket);
    } finally {
      database.stop(true);
    }
  });
});
