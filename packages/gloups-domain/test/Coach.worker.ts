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

import { CoachActions } from '../src/Ai/CoachActions.ts';
import { answeringCoach } from '../src/Coach/AnsweringCoach.policy.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { PersonId } from '../src/Person.id.ts';
import { PhotoStore } from '../src/PhotoStore.external.ts';
import { Session, Unauthorized } from '../src/Session.middleware.ts';
import { Throttle } from '../src/Throttle.middleware.ts';
import { answered, besides, cafe, Coaching, scripted, wrote } from './Coach.fixtures.ts';

/** How long a turn has here, in seconds: nobody waits five minutes for a test. */
export const DEADLINE = 12;

export class CoachingApi extends Domain.Api('CoachingApi', {
  model: Coaching,
  commands: ['AskCoach', 'CancelTurn', 'ClearThread'],
  views: ['CoachTurnSheet', 'Conversation', 'DaySheet', 'Me'],
}) {}

/** One line of the test's model: what a real one writes or does, or the end of the host it is read from. */
export const Line = Schema.fromJsonString(
  Schema.Union([
    Schema.TaggedStruct('Wrote', { text: Schema.String }),
    Schema.TaggedStruct('Logs', { callId: Schema.String }),
    Schema.TaggedStruct('Answered', { text: Schema.String }),
    Schema.TaggedStruct('Dies', {}),
  ]),
);

/** Asks the test, at the address the question is, and does each line as it comes. */
const AskingTheTest = scripted({
  voice: ({ question }) =>
    HttpClient.get(question).pipe(
      HttpClientResponse.stream,
      Stream.decodeText,
      Stream.splitLines,
      Stream.mapEffect((line) => Schema.decodeEffect(Line)(line)),
      Stream.mapEffect((line) => {
        if (line._tag === 'Dies') return Effect.die(new Error('the host went away'));
        if (line._tag === 'Wrote') return Effect.succeed(wrote(line.text));
        if (line._tag === 'Answered') return Effect.succeed(answered({ text: line.text }));
        return CoachActions.pipe(
          Effect.flatMap((actions) => actions.logMeal({ description: 'un café au lait' }, line.callId)),
          Effect.as(wrote('Noté. ')),
        );
      }),
      Stream.orDie,
      Stream.provide(FetchHttpClient.layer),
    ),
  reader: { text: () => Effect.succeed(cafe) },
});

const NoPhotos = PhotoStore.toLayer(
  Effect.succeed({ read: () => Effect.succeed(null), remove: () => Effect.void, removeAll: () => Effect.void }),
);

/** Whoever the token names. The real check is tested with the sessions it reads. */
const SessionAsTold = Layer.succeed(Session, (effect, { headers }) => {
  const token = headers['authorization'];
  return token === undefined
    ? Effect.fail(Unauthorized.make())
    : Effect.provideService(effect, CurrentPerson, { personId: PersonId.make(token) });
});

const Hosted = Layer.mergeAll(SessionAsTold, Layer.succeed(Throttle, (effect) => effect)).pipe(
  Layer.provideMerge(Coaching.layer(Layer.merge(besides, answeringCoach(`${DEADLINE} seconds`)))),
  Layer.provide([AskingTheTest, NoPhotos, DomainCloudflare.layerDurableObjects({ jurisdiction: 'eu' })]),
);

export default class CoachProbe extends Cloudflare.Worker<CoachProbe>()(
  'CoachProbe',
  {
    main: import.meta.url,
    compatibility: { flags: ['nodejs_compat'], date: '2026-08-31' },
    observability: { enabled: false },
  },
  Effect.map(CoachingApi, ({ fetch }) => ({ fetch })).pipe(Effect.provide(Hosted)),
) {}
