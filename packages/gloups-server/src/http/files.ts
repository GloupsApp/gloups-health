import { BunStream } from '@effect/platform-bun';
import { createReadStream } from 'node:fs';
import { HttpServerResponse } from 'effect/http';

export function streamFile(
  path: string,
  headers: Record<string, string>,
): HttpServerResponse.HttpServerResponse {
  return HttpServerResponse.stream(
    BunStream.fromReadable({
      evaluate: () => createReadStream(path),
      onError: () => new Error('Unable to stream file'),
    }),
    { headers },
  );
}
