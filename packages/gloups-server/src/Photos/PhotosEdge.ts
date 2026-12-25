import { EdgeApi, PHOTO_MAX_BYTES, photoKey, PhotoNotFound, SignedInPerson, TooManyRequests } from '@gloups/contracts';
import { ByteSize, Effect, Layer } from 'effect';
import { HttpServerRequest, HttpServerResponse } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { RateLimits } from '../Edge/RateLimits.ts';
import { isPhotoOf } from './photo-key.ts';
import { Photos } from './Photos.ts';

/** A key can be written to again, so a phone asks again after a day. */
const CACHED = { 'cache-control': 'private, max-age=86400' };

/** `EdgeApi`'s photos, each reached only by the person it belongs to. */
export const PhotosEdge = HttpApiBuilder.group(
  EdgeApi,
  'photos',
  Effect.fnUntraced(function* (handlers) {
    const photos = yield* Photos;
    const limits = yield* RateLimits;
    return handlers
      .handle(
        'save',
        Effect.fnUntraced(function* ({ params, payload }) {
          const { personId } = yield* SignedInPerson;
          const allowed = yield* limits.allow({ route: 'photo of a person', caller: personId, perMinute: 30 });
          if (!allowed) return yield* TooManyRequests.make({});
          const key = photoKey({ personId, ...params });
          yield* photos.save(key, payload);
          return { key };
        }),
      )
      .handle(
        'remove',
        Effect.fnUntraced(function* ({ params }) {
          const { personId } = yield* SignedInPerson;
          yield* photos.remove([photoKey({ personId, ...params })]);
        }),
      )
      .handle(
        'read',
        Effect.fnUntraced(function* ({ query }) {
          const { personId } = yield* SignedInPerson;
          const photo = isPhotoOf(personId)(query.key) ? yield* photos.open(query.key, query.width) : null;
          if (photo === null) return yield* PhotoNotFound.make({});
          return HttpServerResponse.stream(photo.body, {
            contentType: 'image/jpeg',
            contentLength: photo.size,
            headers: CACHED,
          });
        }),
      );
  }),
).pipe(
  // The body is read before its schema judges it: without this, all of it.
  Layer.provide(Layer.succeed(HttpServerRequest.MaxBodySize, ByteSize.bytes(PHOTO_MAX_BYTES))),
);
