import { describe, expect, it } from 'bun:test';
import { Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { Auth } from './auth';
import { Identity } from './identity';

const sessions = new Map([['live-token', UserId.make('user-1')]]);

const identity = Layer.succeed(Identity)({
  sessionOwner: (token) => Effect.succeed(sessions.get(token) ?? null),
  cookieOwner: (cookie) => Effect.succeed(cookie === 'session=web' ? UserId.make('user-1') : null),
  respond: (request) => Effect.succeed(new Response(`answered ${new URL(request.url).pathname}`)),
  agentResource: null,
  agentGrant: () => Effect.succeed(null),
  connectedAgents: () => Effect.succeed([]),
  disconnect: () => Effect.void,
  authorizationServerMetadata: () => Effect.succeed(new Response(null, { status: 404 })),
  protectedResourceMetadata: () => Effect.succeed(new Response(null, { status: 404 })),
});

const run = <A, E>(effect: Effect.Effect<A, E, Auth>) =>
  effect.pipe(Effect.provide(Auth.layer.pipe(Layer.provide(identity))), Effect.runPromise);

describe('Auth', () => {
  it('answers who holds a live session', () =>
    run(
      Effect.gen(function* () {
        const owner = yield* Auth.use((auth) => auth.authenticate('live-token'));

        expect(owner).toBe(UserId.make('user-1'));
      }),
    ));

  it('refuses a token that opens no session', () =>
    run(
      Effect.gen(function* () {
        const failure = yield* Auth.use((auth) => Effect.flip(auth.authenticate('unknown-token')));

        expect(failure._tag).toBe('InvalidSession');
      }),
    ));

  it('hands sign-in requests to the identity provider', () =>
    run(
      Effect.gen(function* () {
        const response = yield* Auth.use((auth) =>
          auth.signIn(new Request('http://localhost/api/auth/sign-in/email', { method: 'POST' })),
        );
        const text = yield* Effect.promise(() => response.text());

        expect(text).toBe('answered /api/auth/sign-in/email');
      }),
    ));
});
