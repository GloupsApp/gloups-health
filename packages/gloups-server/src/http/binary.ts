import { Effect } from 'effect';
import { dual } from 'effect/Function';
import { type HttpPlatform, HttpServerResponse } from 'effect/http';
import type { BinarySource } from '../shared/domain/binary';
import { NotFound } from './errors';

/** Sends a binary source from either local disk or an object-storage stream. */
type Sent = Effect.Effect<HttpServerResponse.HttpServerResponse, NotFound, HttpPlatform.HttpPlatform>;

export const sendBinary: {
  (headers: Record<string, string>, message: string): (source: BinarySource) => Sent;
  (source: BinarySource, headers: Record<string, string>, message: string): Sent;
} = dual(3, (source: BinarySource, headers: Record<string, string>, message: string): Sent => {
  switch (source._tag) {
    case 'File':
      return HttpServerResponse.file(source.path, { headers }).pipe(Effect.mapError(() => NotFound.make({ message })));
    case 'Bytes':
      return Effect.succeed(HttpServerResponse.uint8Array(source.bytes, { headers }));
    case 'Stream':
      return Effect.succeed(
        HttpServerResponse.stream(source.stream, {
          headers,
          ...(source.contentLength === undefined ? {} : { contentLength: source.contentLength }),
        }),
      );
  }
});
