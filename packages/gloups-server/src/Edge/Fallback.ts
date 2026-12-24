import { Array as Arr } from 'effect';
import { HttpRouter, HttpServerResponse } from 'effect/http';

/** Every method but HEAD: the router then answers a HEAD as the GET of the same address, for a probe. */
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'QUERY'] as const;

/** A 503 at every address nothing else answers, with the time to wait before asking again. */
export const unavailable = ({
  message,
  retryAfterSeconds,
}: {
  readonly message: string;
  readonly retryAfterSeconds: number;
}) =>
  HttpRouter.addAll(
    Arr.map(METHODS, (method) =>
      HttpRouter.route(
        method,
        '/*',
        HttpServerResponse.jsonUnsafe(
          { statusCode: 503, message },
          { status: 503, headers: { 'retry-after': String(retryAfterSeconds) } },
        ),
      ),
    ),
  );

/**
 * Every address nothing answers any more: most are those of apps from before
 * the rebuild. Their queue of unsent meals drops an entry on nearly any 4xx
 * and keeps it on a 503, until an update sends it the new way.
 */
export const Fallback = unavailable({ message: 'update_required', retryAfterSeconds: 3600 });
