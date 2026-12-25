import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Domain from '@alchemy.run/domain';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';

import { EstimationItem, Estimation } from '../src/Ai/Estimation.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { PersonId } from '../src/Person.id.ts';
import { PhotoStore } from '../src/PhotoStore.external.ts';
import { readingPlate } from '../src/Reading/ReadingPlate.policy.ts';
import { Session, Unauthorized } from '../src/Session.middleware.ts';
import { Throttle } from '../src/Throttle.middleware.ts';
import { besides, Plates, scripted } from './Reading.fixtures.ts';

/** The deadline of a reading here, in seconds: nobody waits five minutes for a test. */
export const DEADLINE = 12;

export class PlatesApi extends Domain.Api('PlatesApi', {
  model: Plates,
  commands: ['AskEstimate', 'RemoveMeal'],
  views: ['DaySheet', 'Me'],
}) {}

/** One line of the test's model: what a real one writes, or the end of the host it is read from. */
export const Line = Schema.fromJsonString(
  Schema.Union([
    Schema.TaggedStruct('Part', { part: EstimationItem }),
    Schema.TaggedStruct('Restarted', {}),
    Schema.TaggedStruct('Done', { value: Estimation, model: Schema.String }),
    Schema.TaggedStruct('Dies', {}),
  ]),
);

/** Asks the test, at the address the photo's note gives, and hands over each line as it comes. */
const { layer: AskingTheTest } = scripted({
  photo: ({ note = '' }) =>
    HttpClient.get(note).pipe(
      HttpClientResponse.stream,
      Stream.decodeText,
      Stream.splitLines,
      Stream.mapEffect((line) => Schema.decodeEffect(Line)(line)),
      Stream.mapEffect((line) => (line._tag === 'Dies' ? Effect.die(new Error('the host went away')) : Effect.succeed(line))),
      Stream.orDie,
      Stream.provide(FetchHttpClient.layer),
    ),
});

const AnyPhoto = PhotoStore.toLayer(
  Effect.succeed({
    read: () => Effect.succeed(new Uint8Array([1])),
    remove: () => Effect.void,
    removeAll: () => Effect.void,
  }),
);

/** Whoever the token names. The real check is tested with the sessions it reads. */
const SessionAsTold = Layer.succeed(Session, (effect, { headers }) => {
  const token = headers['authorization'];
  return token === undefined
    ? Effect.fail(Unauthorized.make())
    : Effect.provideService(effect, CurrentPerson, { personId: PersonId.make(token) });
});

const Hosted = Layer.mergeAll(SessionAsTold, Layer.succeed(Throttle, (effect) => effect)).pipe(
  Layer.provideMerge(Plates.layer(Layer.merge(besides, readingPlate(`${DEADLINE} seconds`)))),
  Layer.provide([AskingTheTest, AnyPhoto, DomainCloudflare.layerDurableObjects({ jurisdiction: 'eu' })]),
);

export default class ReadingProbe extends Cloudflare.Worker<ReadingProbe>()(
  'ReadingProbe',
  {
    main: import.meta.url,
    compatibility: { flags: ['nodejs_compat'], date: '2026-08-31' },
    observability: { enabled: false },
  },
  Effect.map(PlatesApi, ({ fetch }) => ({ fetch })).pipe(Effect.provide(Hosted)),
) {}
