import * as Cloudflare from '@alchemy.run/cloudflare';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { Gloups, GloupsHandlers } from '../src/Gloups.model.ts';
import { GloupsApi } from '../src/GloupsApi.api.ts';
import { PersonId } from '../src/Person.id.ts';
import { Session, Unauthorized } from '../src/Session.middleware.ts';
import { Throttle } from '../src/Throttle.middleware.ts';
import { model, outside, silence } from './Gloups.fixtures.ts';

/** Whoever the token names. The real check is tested with the sessions it reads. */
const SessionAsTold = Layer.succeed(Session, (effect, { headers }) => {
  const token = headers['authorization'];
  return token === undefined
    ? Effect.fail(Unauthorized.make())
    : Effect.provideService(effect, CurrentPerson, { personId: PersonId.make(token) });
});

const Hosted = Layer.mergeAll(SessionAsTold, Layer.succeed(Throttle, (effect) => effect)).pipe(
  Layer.provideMerge(Gloups.layer(GloupsHandlers)),
  Layer.provide([model(silence), outside().layer, DomainCloudflare.layerDurableObjects({ jurisdiction: 'eu' })]),
);

/** The whole model, over a model of the world that never says a word: whatever is asked of it stays under way. */
export default class GloupsProbe extends Cloudflare.Worker<GloupsProbe>()(
  'GloupsProbe',
  {
    main: import.meta.url,
    compatibility: { flags: ['nodejs_compat'], date: '2026-08-31' },
    observability: { enabled: false },
  },
  Effect.map(GloupsApi, ({ fetch }) => ({ fetch })).pipe(Effect.provide(Hosted)),
) {}
