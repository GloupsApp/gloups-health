import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { ConfigProvider, Effect } from 'effect';
import { startApi } from '../src/app';
import { makeTestApi, testEffect, type TestApi } from './test-api';
import { request } from './http';

describe('health', () => {
  let app: TestApi;

  beforeAll(
    testEffect(function* () {
      app = yield* makeTestApi();
    }),
  );

  afterAll(
    testEffect(function* () {
      yield* app?.closeEffect() ?? Effect.void;
    }),
  );

  it(
    'answers on GET /health',
    testEffect(function* () {
      const response = yield* request(app.url).get('/health').expect(200);
      expect(response.body).toEqual({ status: 'ok' });
    }),
  );

  it.each([
    { mode: 'default TLS negotiation', query: '', firstPacket: 80_877_103 },
    { mode: 'TLS disabled', query: '?sslmode=disable', firstPacket: 196_608 },
  ])('checks the database at startup with $mode', ({ query, firstPacket }) =>
    Effect.gen(function* () {
      let received = Buffer.alloc(0);
      const database = yield* Effect.acquireRelease(
        Effect.sync(() =>
          Bun.listen({
            hostname: '127.0.0.1',
            port: 0,
            socket: {
              data(socket, bytes) {
                received = Buffer.concat([received, bytes]);
                if (received.length >= 8) socket.terminate();
              },
            },
          }),
        ),
        (listener) => Effect.sync(() => listener.stop(true)),
      );

      const provider = ConfigProvider.fromEnvRecord({
        NODE_ENV: 'test',
        DATABASE_URL: `postgres://synthetic:synthetic@127.0.0.1:${database.port}/synthetic${query}`,
        BETTER_AUTH_SECRET: 'synthetic-test-secret-of-at-least-32-bytes',
        BETTER_AUTH_URL: 'http://localhost:3000',
      });
      const started = yield* Effect.tryPromise({
        try: () => startApi(provider, { port: 0 }),
        catch: () => 'refused' as const,
      }).pipe(
        Effect.matchEffect({
          onFailure: () => Effect.succeed(false),
          onSuccess: (server) => Effect.promise(() => server.close()).pipe(Effect.as(true)),
        }),
      );

      expect(started).toBe(false);
      expect(received.readUInt32BE(4)).toBe(firstPacket);
    }).pipe(Effect.scoped, Effect.runPromise),
  );
});
