import * as Cloudflare from '@alchemy.run/cloudflare';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import { SignedInPerson } from '@gloups/contracts';
import { AccountDirectory } from '@gloups/domain/AccountDirectory.external';
import * as Http from 'alchemy/Http';
import { Array as Arr, Cause, Config, Effect, Layer, Option, String as Str } from 'effect';
import { HttpRouter, HttpServerRequest } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { AccountDirectoryLive } from '../../src/Identity/AccountDirectory.ts';
import { AccountsDb } from '../../src/Identity/AccountsDb.ts';
import { AgentGrants, AgentGrantsLive } from '../../src/Identity/AgentGrants.ts';
import { Auth, AuthLive, SIGN_IN_PATH } from '../../src/Identity/Auth.ts';
import { sessionLive, SignedInLive } from '../../src/Identity/Session.ts';
import { SettingsLive } from '../../src/Settings.ts';
import { Journal, JournalApi, NotesLive, ProbeApi } from './identity.model.ts';

const exchanged: string[] = [];

/**
 * Apple and Google, answered here: both sign with the test's keys, and swap a
 * code for a token. The code is the token itself. Nothing else leaves.
 */
function answerForProviders(keys: string) {
  globalThis.fetch = Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const { hostname, pathname } = new URL(request.url);
      const address = `${hostname}${pathname}`;
      if (address === 'www.googleapis.com/oauth2/v3/certs' || address === 'appleid.apple.com/auth/keys') {
        return Promise.resolve(new Response(keys, { headers: { 'content-type': 'application/json' } }));
      }
      if (address === 'oauth2.googleapis.com/token' || address === 'appleid.apple.com/auth/token') {
        return request.text().then((body) => {
          exchanged.push(body);
          return Response.json({
            access_token: 'synthetic-access',
            refresh_token: 'synthetic-refresh',
            id_token: new URLSearchParams(body).get('code'),
            token_type: 'bearer',
            expires_in: 3600,
          });
        });
      }
      return Promise.reject(new Error(`the test answers nothing at ${address}`));
    },
    { preconnect: () => {} },
  );
}

const Whoami = HttpApiBuilder.group(ProbeApi, 'whoami', (handlers) =>
  handlers.handle('read', () => SignedInPerson).handle('write', () => SignedInPerson),
);

const Probe = HttpApiBuilder.group(
  ProbeApi,
  'probe',
  Effect.fnUntraced(function* (handlers) {
    const db = yield* Cloudflare.D1.QueryDatabase(AccountsDb);
    const accounts = yield* AccountDirectory;
    const grants = yield* AgentGrants;
    return handlers
      .handle('sql', ({ payload }) =>
        db
          .prepare(payload.sql)
          .bind(...payload.values)
          .all<Record<string, unknown>>()
          .pipe(
            Effect.map(({ results }) => ({ rows: results, failure: '' })),
            Effect.catchCause((cause) => Effect.succeed({ rows: [], failure: Cause.pretty(cause) })),
          ),
      )
      .handle('account', ({ params }) =>
        Effect.all(
          {
            email: accounts.email(params),
            exists: accounts.exists(params),
            signInWays: accounts.signInWays(params),
          },
          { concurrency: 'unbounded' },
        ),
      )
      .handle('removeAccount', ({ params }) => accounts.remove(params))
      .handle('grant', ({ params }) => Effect.map(grants.grant(params.token), Option.getOrNull))
      .handle('agents', ({ params }) => grants.connected(params.person))
      .handle('disconnect', ({ params }) => grants.disconnect(params.person, params.clientId))
      .handle('exchanged', () => Effect.sync(() => Arr.copy(exchanged)));
  }),
);

// Judged again every other second, so that a test sees an open read end.
const Hosted = Layer.mergeAll(sessionLive('2 seconds'), SignedInLive, AgentGrantsLive).pipe(
  Layer.provideMerge(AuthLive),
  Layer.provideMerge(Layer.mergeAll(SettingsLive, AccountDirectoryLive)),
  Layer.provideMerge(Journal.layer(NotesLive)),
  Layer.provideMerge(DomainCloudflare.layerDurableObjects({ jurisdiction: 'eu' })),
  Layer.provideMerge(Cloudflare.D1.QueryDatabaseBinding),
);

/** Identity as the API hosts it, over a journal of notes. */
export default class IdentityProbe extends Cloudflare.Worker<IdentityProbe>()(
  'IdentityProbe',
  {
    main: import.meta.url,
    compatibility: { flags: ['nodejs_compat'], date: '2026-08-31' },
    observability: { enabled: false },
  },
  Effect.gen(function* () {
    const keys = yield* Config.String('SYNTHETIC_PROVIDER_KEYS');
    // This also runs in the deploying process, which needs its network.
    if (globalThis.__ALCHEMY_RUNTIME__ === true) yield* Effect.sync(() => answerForProviders(keys));
    const auth = yield* Auth;
    const journal = yield* JournalApi;
    const beside = yield* HttpApiBuilder.layer(ProbeApi).pipe(
      Layer.provide([Whoami, Probe]),
      Layer.provide(Http.Platform),
      HttpRouter.toHttpEffect,
      Effect.orDie,
    );
    return {
      fetch: Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const { pathname } = new URL(request.url, 'http://localhost');
        if (Str.startsWith(pathname, `${SIGN_IN_PATH}/`)) return yield* auth.respond;
        if (pathname === '/api/whoami' || Str.startsWith(pathname, '/probe/')) return yield* beside;
        return yield* journal.fetch;
      }),
    };
  }).pipe(Effect.provide(Hosted)),
) {}
