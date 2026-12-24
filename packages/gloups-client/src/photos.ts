import { EdgeApi, PHOTO_MAX_BYTES, type SignedOut, type TooManyRequests } from '@gloups/contracts';
import { personOf } from '@gloups/domain/owned';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as HttpApiClient from 'effect/http-api/HttpApiClient';
import * as HttpClient from 'effect/http/HttpClient';
import type { HttpClientError } from 'effect/http/HttpClientError';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';

/** Where the server keeps a photo of a meal, which is what a write calls it. */
export function photoKey(photo: {
  readonly day: string;
  readonly mealId: string;
  readonly position: number;
}): string {
  return `${personOf(photo.day)}/${photo.mealId}/${photo.position}.jpg`;
}

function addressOf(key: string) {
  const [, mealId, position] = /^[^/]+\/([^/]+)\/(\d+)\.jpg$/u.exec(key) ?? [];
  return mealId === undefined || position === undefined ? null : { mealId, position: Number(position) };
}

/** The phone could not give the file: it is gone, or the phone is locked. */
export class PhotoUnreadable extends Schema.TaggedError<PhotoUnreadable, { readonly brand: unique symbol }>()(
  'PhotoUnreadable',
  {},
) {}

/**
 * The photos that wait on the phone. The app implements it over its own files.
 * An entry can outlive an update of the app, after which an iPhone gives it
 * another folder: a file goes by its name, never by its whole address.
 */
export class PhotoFiles extends Context.Service<
  PhotoFiles,
  {
    readonly read: (file: string) => Effect.Effect<Uint8Array, PhotoUnreadable>;
    /** Frees a file nothing waits for any more. One that is gone is fine. */
    readonly remove: (file: string) => Effect.Effect<void>;
    /** Frees every file, those nothing names any more too: their person signs out. */
    readonly removeAll: Effect.Effect<void>;
  }
>()('@gloups/client/photos/PhotoFiles') {}

/** The server would never take this photo: it is empty, too large, or under a name of another kind. */
export class PhotoRefused extends Schema.TaggedError<PhotoRefused, { readonly brand: unique symbol }>()(
  'PhotoRefused',
  {},
) {}

type Trouble = SignedOut | TooManyRequests | HttpClientError | Schema.SchemaError;

/** The photos as the server keeps them. */
export class PhotoServer extends Context.Service<
  PhotoServer,
  {
    /** Safe to repeat: the key says where it goes. */
    readonly save: (key: string, photo: Uint8Array) => Effect.Effect<void, PhotoRefused | Trouble>;
    /** For a photo whose meal never came to be. One that is gone is fine. */
    readonly remove: (key: string) => Effect.Effect<void, Trouble>;
  }
>()('@gloups/client/photos/PhotoServer') {
  static readonly layer = ({ origin, token }: { readonly origin: string; readonly token: Redacted.Redacted }) =>
    Layer.effect(
      PhotoServer,
      Effect.gen(function* () {
        const { photos } = yield* HttpApiClient.make(EdgeApi, {
          baseUrl: origin,
          transformClient: HttpClient.mapRequest(HttpClientRequest.bearerToken(Redacted.value(token))),
        });
        return PhotoServer.of({
          save: Effect.fn('PhotoServer.save')(function* (key, payload) {
            const params = addressOf(key);
            // Looked at here, because the server may cut a connection that sends too much
            // rather than answer it, which reads as a network that is away.
            if (params === null || payload.length === 0 || payload.length > PHOTO_MAX_BYTES) {
              return yield* PhotoRefused.make();
            }
            yield* photos.save({ params, payload });
          }),
          remove: Effect.fn('PhotoServer.remove')(function* (key) {
            const params = addressOf(key);
            if (params !== null) yield* photos.remove({ params });
          }),
        });
      }),
    );
}
