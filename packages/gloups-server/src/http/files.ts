import { HttpServerResponse } from 'effect/http';

/** Handed to the server as a file, so it sends the length a stream would lose. */
export function streamFile(
  path: string,
  headers: Record<string, string>,
): HttpServerResponse.HttpServerResponse {
  return HttpServerResponse.raw(Bun.file(path), { headers });
}
