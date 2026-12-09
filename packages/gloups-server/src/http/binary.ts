import { Effect } from 'effect';
import { HttpServerResponse } from 'effect/http';
import type { BinarySource } from '../shared/domain/binary';
import { NotFound } from './errors';

/** Sends a binary source from either local disk or an object-storage stream. */
export function sendBinary(source: BinarySource, headers: Record<string, string>, message: string) {
  switch (source._tag) {
    case 'File':
      return HttpServerResponse.file(source.path, { headers }).pipe(Effect.mapError(() => new NotFound({ message })));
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
}
