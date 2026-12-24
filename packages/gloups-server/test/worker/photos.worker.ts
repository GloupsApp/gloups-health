import * as Cloudflare from '@alchemy.run/cloudflare';
import { EdgeApi, RateLimit, SignedIn, SignedInPerson, SignedOut } from '@gloups/contracts';
import { PersonId } from '@gloups/domain/Person.id';
import { PhotoStore } from '@gloups/domain/PhotoStore.external';
import * as Http from 'alchemy/Http';
import { Array as Arr, Effect, Layer, Option, Schema, String as Str } from 'effect';
import { HttpApi, HttpApiBuilder } from 'effect/http-api';
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { RateLimits } from '../../src/Edge/RateLimits.ts';
import { PhotosBucket } from '../../src/Photos/PhotosBucket.ts';
import { PhotosEdge } from '../../src/Photos/PhotosEdge.ts';
import { PhotosLive } from '../../src/Photos/Photos.ts';
import { PhotoStoreLive } from '../../src/Photos/PhotoStore.ts';

/** `EdgeApi` with nothing but its photos: the same group, under the same name. */
const PhotosApi = HttpApi.make(EdgeApi.identifier).add(EdgeApi.groups.photos);

/** Whoever the token names. The real check is tested with the sessions it reads. */
const SignedInAsTold = Layer.succeed(SignedIn, (effect) =>
  Effect.gen(function* () {
    const { headers } = yield* HttpServerRequest.HttpServerRequest;
    const person = Option.map(Option.fromNullishOr(headers.authorization), Str.replace('Bearer ', ''));
    if (Option.isNone(person)) return yield* SignedOut.make({});
    return yield* Effect.provideService(effect, SignedInPerson, { personId: person.value });
  }),
);

const Unlimited = Layer.merge(
  Layer.succeed(RateLimit, (effect) => effect),
  Layer.succeed(RateLimits, { allow: () => Effect.succeed(true) }),
);

/** What the journal asks for, and what the bucket then holds. */
const Asked = Schema.Union([
  Schema.TaggedStruct('Read', { key: Schema.String }),
  Schema.TaggedStruct('Remove', { keys: Schema.Array(Schema.String) }),
  Schema.TaggedStruct('RemoveAll', { person: PersonId }),
  Schema.TaggedStruct('Put', { keys: Schema.Array(Schema.String) }),
  Schema.TaggedStruct('Keys', { prefix: Schema.String }),
]);

/** The photos as the API's Worker serves them, with a door to the journal's side of them. */
export default class PhotosProbe extends Cloudflare.Worker<PhotosProbe>()(
  'PhotosProbe',
  { main: import.meta.url, compatibility: { flags: ['nodejs_compat'], date: '2026-08-31' } },
  Effect.gen(function* () {
    const bucket = yield* Cloudflare.R2.ReadWriteBucket(PhotosBucket);
    const store = yield* PhotoStore;
    const edge = yield* HttpApiBuilder.layer(PhotosApi).pipe(
      Layer.provide(PhotosEdge),
      Layer.provide([SignedInAsTold, Unlimited, Http.Platform]),
      HttpRouter.toHttpEffect,
      Effect.orDie,
    );

    const answer = Effect.fnUntraced(function* () {
      const asked = yield* HttpServerRequest.schemaBodyJson(Asked);
      switch (asked._tag) {
        case 'Read': {
          const bytes = yield* store.read(asked);
          return bytes === null ? null : Arr.fromIterable(bytes);
        }
        case 'Remove':
          return yield* Effect.as(store.remove(asked), null);
        case 'RemoveAll':
          return yield* Effect.as(store.removeAll(asked), null);
        case 'Put':
          return yield* Effect.forEach(asked.keys, (key) => bucket.put(key, key), { concurrency: 6 }).pipe(
            Effect.as(null),
          );
        case 'Keys': {
          const { objects } = yield* bucket.list({ prefix: asked.prefix });
          return Arr.map(objects, (object) => object.key);
        }
      }
    });

    return {
      fetch: Effect.gen(function* () {
        const { url } = yield* HttpServerRequest.HttpServerRequest;
        return yield* Str.startsWith(url, '/journal')
          ? answer().pipe(
              Effect.orDie,
              Effect.map((found) => HttpServerResponse.jsonUnsafe(found)),
            )
          : edge;
      }),
    };
  }).pipe(
    Effect.provide(
      PhotoStoreLive.pipe(
        Layer.provideMerge(PhotosLive),
        Layer.provideMerge(Cloudflare.R2.ReadWriteBucketBinding),
        Layer.provide(Cloudflare.Images.ImagesBinding),
      ),
    ),
  ),
) {}
