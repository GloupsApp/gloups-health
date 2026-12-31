import { AgentNotConnected, EdgeApi, SignedInPerson } from '@gloups/contracts';
import { PersonId } from '@gloups/domain/Person.id';
import * as Http from 'alchemy/Http';
import { ByteSize, Effect, Layer } from 'effect';
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { SignedWebhookLive, StoreEvents } from '../Billing/StoreEvents.ts';
import { AgentGrants } from '../Identity/AgentGrants.ts';
import { SignedInLive } from '../Identity/Session.ts';
import { CatalogueEdge } from '../Library/CatalogueEdge.ts';
import { PhotosEdge } from '../Photos/PhotosEdge.ts';
import { MobileEvents } from '../Telemetry/MobileEvents.ts';
import { Fallback } from './Fallback.ts';
import { Healthz } from './Healthz.ts';
import { RateLimitLive } from './RateLimits.ts';
import { SignInRoutes } from './SignIn.ts';
import { WellKnown } from './WellKnown.ts';

const person = Effect.map(SignedInPerson, ({ personId }) => PersonId.make(personId));

const AgentsEdge = HttpApiBuilder.group(
  EdgeApi,
  'agents',
  Effect.fnUntraced(function* (handlers) {
    const grants = yield* AgentGrants;
    return handlers
      .handle('list', () => Effect.flatMap(person, grants.connected))
      .handle(
        'disconnect',
        Effect.fnUntraced(function* ({ params }) {
          const owner = yield* person;
          const removed = yield* grants.disconnect(owner, params.clientId);
          if (!removed) return yield* AgentNotConnected.make({});
        }),
      );
  }),
);

const EventsEdge = HttpApiBuilder.group(
  EdgeApi,
  'events',
  Effect.fnUntraced(function* (handlers) {
    const mobile = yield* MobileEvents;
    return handlers.handle('record', ({ payload }) => mobile.record(payload.events));
  }),
);

/**
 * All that is not a photo is a few lines. A body is read whole before anyone
 * looks at who sent it, and the requests of a Worker share its memory.
 */
const SmallBodies = Layer.succeed(HttpServerRequest.MaxBodySize, ByteSize.kibibytes(64));

/** The policy lives on the website. Older apps still open this address. */
const Privacy = HttpRouter.add(
  'GET',
  '/privacy',
  HttpServerResponse.redirect('https://gloups.app/privacy', { status: 302 }),
);

/**
 * Every address the API answers but two: the Worker adds the agents' `/mcp`
 * and the journal's `/api/*` to the same router. The most exact address wins
 * there, so the order they come in says nothing.
 */
export const EdgeLive = Layer.mergeAll(
  HttpApiBuilder.layer(EdgeApi).pipe(
    Layer.provide([
      Layer.mergeAll(AgentsEdge, CatalogueEdge, EventsEdge, StoreEvents).pipe(Layer.provide(SmallBodies)),
      PhotosEdge,
    ]),
    Layer.provide([RateLimitLive, SignedInLive, SignedWebhookLive]),
  ),
  Fallback,
  Healthz,
  Privacy,
  SignInRoutes,
  WellKnown,
).pipe(Layer.provide(Http.Platform));
