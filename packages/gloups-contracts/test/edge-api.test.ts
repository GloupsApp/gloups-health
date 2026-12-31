import { describe, expect, it } from 'bun:test';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import type * as Scope from 'effect/Scope';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';
import * as HttpRouter from 'effect/http/HttpRouter';
import * as HttpServer from 'effect/http/HttpServer';
import * as HttpServerRequest from 'effect/http/HttpServerRequest';
import * as HttpApiBuilder from 'effect/http-api/HttpApiBuilder';
import * as HttpApiClient from 'effect/http-api/HttpApiClient';
import {
  AgentNotConnected,
  EdgeApi,
  PHOTO_MAX_BYTES,
  PhotoNotFound,
  RateLimit,
  SignedIn,
  SignedInPerson,
  SignedOut,
  SignedWebhook,
  TooManyRequests,
  WebhookRefused,
} from '../src/index';

const API = 'https://api.example';
const SAM = { authorization: 'Bearer synthetic-sam' };
const STORE = { authorization: 'synthetic-webhook-secret' };
const BUSY = { 'x-synthetic-busy': 'yes' };

const agent = {
  clientId: 'agent-1',
  name: 'Synthetic assistant',
  uri: null,
  scopes: ['meals:read' as const],
  connectedAt: DateTime.makeUnsafe('2026-06-01T08:00:00.000Z'),
};
const photo = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9);
const mealId = '0b8f6a44-9f0e-4d51-8f0b-2f4f0b6f3f11';
const barcode = '3033710065967';

/** A server that keeps nothing: it answers as each endpoint's contract says. */
const Handlers = Layer.mergeAll(
  HttpApiBuilder.group(EdgeApi, 'agents', (handlers) =>
    handlers
      .handle('list', () => Effect.succeed([agent]))
      .handle('disconnect', ({ params }) =>
        params.clientId === agent.clientId ? Effect.void : Effect.fail(AgentNotConnected.make()),
      ),
  ),
  HttpApiBuilder.group(EdgeApi, 'photos', (handlers) =>
    handlers
      .handle('save', ({ params }) =>
        SignedInPerson.useSync(({ personId }) => ({ key: `${personId}/${params.mealId}/${params.position}.jpg` })),
      )
      .handle('remove', () => Effect.void)
      .handle('read', ({ query }) =>
        SignedInPerson.use(({ personId }) =>
          Str.startsWith(query.key, `${personId}/`)
            ? Effect.succeed(Stream.make(photo))
            : Effect.fail(PhotoNotFound.make()),
        ),
      ),
  ),
  HttpApiBuilder.group(EdgeApi, 'catalogue', (handlers) =>
    handlers
      .handle('image', () => Effect.succeed(Stream.make(photo)))
      .handle('file', () => Effect.succeed(Stream.make(photo)))
      .handle('changes', () => Effect.succeed(Stream.make(photo))),
  ),
  HttpApiBuilder.group(EdgeApi, 'events', (handlers) => handlers.handle('record', () => Effect.void)),
  HttpApiBuilder.group(EdgeApi, 'billing', (handlers) =>
    handlers.handle('webhook', ({ payload }) => Effect.succeed({ handled: payload.event.app_user_id === 'sam' })),
  ),
);

const Middleware = Layer.mergeAll(
  Layer.succeed(SignedIn)((handle) =>
    Effect.gen(function* () {
      const { headers } = yield* HttpServerRequest.HttpServerRequest;
      if (headers.authorization !== SAM.authorization) return yield* SignedOut.make();
      return yield* Effect.provideService(handle, SignedInPerson, { personId: 'sam' });
    }),
  ),
  Layer.succeed(SignedWebhook)((handle) =>
    Effect.gen(function* () {
      const { headers } = yield* HttpServerRequest.HttpServerRequest;
      if (headers.authorization !== STORE.authorization) return yield* WebhookRefused.make();
      return yield* handle;
    }),
  ),
  Layer.succeed(RateLimit)((handle) =>
    Effect.gen(function* () {
      const { headers } = yield* HttpServerRequest.HttpServerRequest;
      if (headers['x-synthetic-busy'] !== undefined) return yield* TooManyRequests.make();
      return yield* handle;
    }),
  ),
);

const { handler } = HttpRouter.toWebHandler(
  HttpApiBuilder.layer(EdgeApi).pipe(
    Layer.provide(Handlers),
    Layer.provide(Middleware),
    Layer.provideMerge(HttpServer.layerServices),
  ),
  { disableLogger: true },
);

/** Reaches the server by web requests, which are what a network would carry. */
const http = HttpClient.make((request) =>
  HttpClientRequest.toWeb(request).pipe(
    Effect.orDie,
    Effect.flatMap((sent) => Effect.promise(() => handler(sent))),
    Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
  ),
);

/** The client the app and the web build. */
const clientWith = (headers: Record<string, string>) =>
  HttpApiClient.make(EdgeApi, {
    baseUrl: API,
    transformClient: HttpClient.mapRequest(HttpClientRequest.setHeaders(headers)),
  }).pipe(Effect.provideService(HttpClient.HttpClient, http));

type Answer = ReturnType<typeof http.execute>;
const status = (answer: Answer) => Effect.map(answer, (response) => response.status);
const json = (answer: Answer) => Effect.flatMap(answer, (response) => response.json);
const statusOf = (request: HttpClientRequest.HttpClientRequest) => status(http.execute(request));

function answers<A, E, R>(call: Effect.Effect<A, E, R>, expected: unknown) {
  return Effect.map(call, (answer) => {
    expect<unknown>(answer).toEqual(expected);
  });
}

function refuses<A, E, R>(call: Effect.Effect<A, E, R>, expected: E) {
  return answers(Effect.flip(call), expected);
}

function check<E>(name: string, test: Effect.Effect<void, E, Scope.Scope>) {
  it(name, () => test.pipe(Effect.scoped, Effect.runPromise));
}

describe('the endpoints beside the health journal', () => {
  check(
    'list the connected agents where the web can forward them',
    Effect.gen(function* () {
      const client = yield* clientWith(SAM);
      yield* answers(client.agents.list(), [agent]);

      const raw = http.execute(HttpClientRequest.get(`${API}/api/me/agents`, { headers: SAM }));
      yield* answers(json(raw), [{ ...agent, connectedAt: '2026-06-01T08:00:00.000Z' }]);
    }),
  );

  check(
    'end one agent, and say so when it was not connected',
    Effect.gen(function* () {
      const client = yield* clientWith(SAM);
      yield* answers(client.agents.disconnect({ params: { clientId: agent.clientId } }), undefined);

      const gone = client.agents.disconnect({ params: { clientId: 'gone' } });
      yield* refuses(gone, AgentNotConnected.make());
      yield* answers(statusOf(HttpClientRequest.delete(`${API}/api/me/agents/gone`, { headers: SAM })), 404);
    }),
  );

  check(
    'refuse whoever is not signed in, by name',
    Effect.gen(function* () {
      const client = yield* clientWith({});
      yield* refuses(client.agents.list(), SignedOut.make());

      const requests = [
        HttpClientRequest.get('/api/me/agents'),
        HttpClientRequest.delete('/api/me/agents/agent-1'),
        HttpClientRequest.put(`/media/photos/${mealId}/0`),
        HttpClientRequest.delete(`/media/photos/${mealId}/0`),
        HttpClientRequest.get(`/media/photo?key=sam/${mealId}/0.jpg`),
        HttpClientRequest.get('/catalog/offline/catalog.sqlite?country=fr'),
        HttpClientRequest.get('/catalog/offline/delta.json?country=fr'),
      ];
      for (const request of requests) {
        yield* answers(statusOf(request.pipe(HttpClientRequest.prependUrl(API))), 401);
      }
    }),
  );

  check(
    'keep a photo at an address that sending it again reaches too',
    Effect.gen(function* () {
      const client = yield* clientWith(SAM);
      const params = { mealId, position: 2 };
      const key = `sam/${mealId}/2.jpg`;

      yield* answers(client.photos.save({ params, payload: photo }), { key });
      yield* answers(client.photos.save({ params, payload: photo }), { key });
      yield* answers(client.photos.remove({ params }), undefined);
    }),
  );

  check(
    'read a photo back, whole or at a listed width, to its owner',
    Effect.gen(function* () {
      const client = yield* clientWith(SAM);
      const key = `sam/${mealId}/2.jpg`;

      const whole = yield* client.photos.read({ query: { key } });
      yield* answers(Stream.mkUint8Array(whole), photo);
      const small = yield* client.photos.read({ query: { key, width: '160' } });
      yield* answers(Stream.mkUint8Array(small), photo);

      const someoneElses = client.photos.read({ query: { key: `alex/${mealId}/2.jpg` } });
      yield* refuses(someoneElses, PhotoNotFound.make());
    }),
  );

  check(
    'refuse a photo that is empty, too large or no photo before any handler sees it',
    Effect.gen(function* () {
      const put = (bytes: Uint8Array) =>
        statusOf(
          HttpClientRequest.put(`${API}/media/photos/${mealId}/0`, { headers: SAM }).pipe(
            HttpClientRequest.bodyUint8Array(bytes, 'image/jpeg'),
          ),
        );
      const jpegOf = (size: number) => {
        const bytes = new Uint8Array(size);
        bytes.set(photo.subarray(0, 3));
        return bytes;
      };
      yield* answers(put(jpegOf(PHOTO_MAX_BYTES)), 200);
      yield* answers(put(jpegOf(PHOTO_MAX_BYTES + 1)), 400);
      yield* answers(put(new Uint8Array(0)), 400);
      yield* answers(put(photo.subarray(0, 2)), 400);
      yield* answers(put(new TextEncoder().encode('<html>not a photo</html>')), 400);
    }),
  );

  const outside = [
    HttpClientRequest.delete('/media/photos/..%2Falex/0'),
    HttpClientRequest.delete('/media/photos/meal.w160/0'),
    HttpClientRequest.delete(`/media/photos/${mealId}/-1`),
    HttpClientRequest.delete(`/media/photos/${mealId}/1.5`),
    HttpClientRequest.delete(`/media/photos/${mealId}/100`),
    HttpClientRequest.get(`/media/photo?key=sam/${mealId}/0.jpg&width=161`),
    HttpClientRequest.get('/catalog/image/not-a-barcode'),
    HttpClientRequest.get(`/catalog/image/${barcode}?size=huge`),
    HttpClientRequest.get('/catalog/offline/catalog.sqlite?country=xx'),
    HttpClientRequest.get('/catalog/offline/delta.json'),
  ];
  for (const request of outside) {
    check(
      `refuse ${request.method} ${request.url}`,
      Effect.gen(function* () {
        const sent = request.pipe(HttpClientRequest.prependUrl(API), HttpClientRequest.setHeaders(SAM));
        yield* answers(statusOf(sent), 400);
      }),
    );
  }

  check(
    'serve product images to anyone',
    Effect.gen(function* () {
      const client = yield* clientWith({});
      const image = yield* client.catalogue.image({ params: { code: barcode }, query: { size: 'full' } });
      yield* answers(Stream.mkUint8Array(image), photo);
    }),
  );

  it('give the phone the address of what its system downloads', () => {
    const url = HttpApiClient.urlBuilder(EdgeApi, { baseUrl: API });
    expect(url.catalogue.file({ query: { country: 'us' } })).toBe(`${API}/catalog/offline/catalog.sqlite?country=us`);
    expect(url.photos.read({ query: { key: 'sam/m/0.jpg', width: '480' } })).toBe(
      `${API}/media/photo?key=sam%2Fm%2F0.jpg&width=480`,
    );
  });

  check(
    'take anonymous events',
    Effect.gen(function* () {
      const event = {
        name: 'screen',
        operation: 'home',
        outcome: 'success',
        platform: 'ios',
        release: '1.0.0',
        timestamp: DateTime.toDateUtc(agent.connectedAt),
      } as const;
      const client = yield* clientWith({});
      yield* answers(client.events.record({ payload: { events: [event] } }), undefined);

      // The body a build from before the rebuild sends, to the same address.
      const old = HttpClientRequest.post(`${API}/api/telemetry/mobile`).pipe(
        HttpClientRequest.bodyJsonUnsafe({ events: [{ ...event, timestamp: '2026-06-01T08:00:00.000Z' }] }),
      );
      yield* answers(statusOf(old), 202);
    }),
  );

  check(
    'refuse an event that says more than a listed word or a bounded number',
    Effect.gen(function* () {
      const event = {
        name: 'screen',
        operation: 'home',
        outcome: 'success',
        platform: 'ios',
        release: '1.0.0',
        timestamp: '2026-06-01T08:00:00.000Z',
        durationMs: 1250,
      };
      const report = (events: readonly object[]) =>
        statusOf(
          HttpClientRequest.post(`${API}/api/telemetry/mobile`).pipe(HttpClientRequest.bodyJsonUnsafe({ events })),
        );
      yield* answers(report(Arr.replicate(event, 20)), 202);
      yield* answers(report(Arr.replicate(event, 21)), 400);
      for (const said of [
        { operation: 'synthetic soup' },
        { release: 'a note with spaces' },
        { durationMs: 300_001 },
        { count: 0 },
        { timestamp: 'synthetic soup' },
      ]) {
        yield* answers(report([{ ...event, ...said }]), 400);
      }
    }),
  );

  check(
    'check the webhook before its body, and tell a stranger nothing of its shape',
    Effect.gen(function* () {
      const post = (headers: Record<string, string>, body: unknown) =>
        http.execute(
          HttpClientRequest.post(`${API}/billing/webhook`, { headers }).pipe(HttpClientRequest.bodyJsonUnsafe(body)),
        );
      const event = { id: 'event-1', type: 'RENEWAL', app_user_id: 'sam', expiration_at_ms: null, store: 'APP_STORE' };

      yield* answers(status(post({ authorization: 'wrong' }, { event })), 401);
      yield* answers(status(post({ authorization: 'wrong' }, { nonsense: true })), 401);
      yield* answers(json(post(STORE, { event })), { handled: true });
      // A purchase moved between two accounts names neither as its user.
      const transfer = post(STORE, { event: { id: 'event-2', type: 'TRANSFER' } });
      yield* answers(json(transfer), { handled: false });
      yield* answers(status(post(STORE, { event: { type: 'RENEWAL', app_user_id: 'sam' } })), 400);
    }),
  );

  check(
    'say when to slow down, to everyone but the store',
    Effect.gen(function* () {
      const app = yield* clientWith({ ...SAM, ...BUSY });
      yield* refuses(app.agents.list(), TooManyRequests.make());
      yield* refuses(app.photos.read({ query: { key: 'k' } }), TooManyRequests.make());
      const image = app.catalogue.image({ params: { code: barcode }, query: {} });
      yield* refuses(image, TooManyRequests.make());
      yield* refuses(app.events.record({ payload: { events: [] } }), TooManyRequests.make());

      const store = yield* clientWith({ ...STORE, ...BUSY });
      const event = { id: 'event-3', type: 'TEST', app_user_id: 'sam' };
      yield* answers(store.billing.webhook({ payload: { event } }), { handled: true });
    }),
  );
});
