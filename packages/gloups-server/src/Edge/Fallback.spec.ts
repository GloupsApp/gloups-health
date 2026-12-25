import { describe, expect, it } from 'bun:test';
import { Effect, Layer } from 'effect';
import { HttpRouter, HttpServerResponse } from 'effect/http';
import { Fallback } from './Fallback.ts';

const router = HttpRouter.toWebHandler(
  Layer.merge(Fallback, HttpRouter.add('GET', '/healthz', HttpServerResponse.jsonUnsafe({ status: 'ok' }))),
  { disableLogger: true },
);

const statusOf = (method: string, path: string) =>
  Effect.runPromise(
    Effect.promise(() => router.handler(new Request(`https://api.example.test${path}`, { method }))),
  ).then(({ status }) => status);

describe('the address nothing answers', () => {
  it('leaves a probe that only asks for the head of a page to that page', () =>
    expect(statusOf('HEAD', '/healthz')).resolves.toBe(200));

  it.each(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('asks an old app to wait, on %s', (method) =>
    expect(statusOf(method, '/meals')).resolves.toBe(503),
  );
});
