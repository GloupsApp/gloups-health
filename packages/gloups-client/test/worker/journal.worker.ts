import * as Cloudflare from '@alchemy.run/cloudflare';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import { CurrentPerson } from '@gloups/domain/CurrentPerson.context';
import { Gloups, GloupsHandlers } from '@gloups/domain/Gloups.model';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { PersonId } from '@gloups/domain/Person.id';
import { Session, Unauthorized } from '@gloups/domain/Session.middleware';
import { Throttle } from '@gloups/domain/Throttle.middleware';
import { Silence } from '@gloups/domain/testing/silence';
import * as Effect from 'effect/Effect';
import { HttpServerRequest } from 'effect/http/HttpServerRequest';
import * as HttpServerResponse from 'effect/http/HttpServerResponse';
import * as Layer from 'effect/Layer';
import * as Str from 'effect/String';

/** Whoever the token names is signed in. The server's own check is tested with the sessions it reads. */
const SignedInByToken = Layer.succeed(Session, (effect, { headers }) => {
  const { authorization = '' } = headers;
  const [, name] = /^Bearer (.+)$/u.exec(authorization) ?? [];
  return name === undefined
    ? Unauthorized.make()
    : Effect.provideService(effect, CurrentPerson, { personId: PersonId.make(name) });
});
const Unlimited = Layer.succeed(Throttle, (effect) => effect);

/** The journal on Durable Objects, as the API's Worker serves it. */
export default class JournalProbe extends Cloudflare.Worker<JournalProbe>()(
  'JournalProbe',
  {
    main: import.meta.url,
    compatibility: { flags: ['nodejs_compat'], date: '2026-08-31' },
    observability: { enabled: false },
  },
  Effect.gen(function* () {
    const api = yield* GloupsApi;
    return {
      fetch: Effect.gen(function* () {
        const { url } = yield* HttpServerRequest;
        return yield* Str.startsWith(url, '/api') ? api.fetch : Effect.succeed(HttpServerResponse.empty({ status: 404 }));
      }),
    };
  }).pipe(
    Effect.provide(
      Layer.mergeAll(SignedInByToken, Unlimited, Gloups.layer(GloupsHandlers)).pipe(
        Layer.provideMerge(DomainCloudflare.layerDurableObjects({ jurisdiction: 'eu' })),
        Layer.provide(Silence),
      ),
    ),
  ),
) {}
