import { HttpRouter, HttpServerResponse } from 'effect/http';

/**
 * Every address nothing answers any more: most are those of apps from before
 * the rebuild. Their queue of unsent meals drops an entry on nearly any 4xx
 * and keeps it on a 503, until an update sends it the new way.
 */
export const Fallback = HttpRouter.add(
  '*',
  '/*',
  HttpServerResponse.jsonUnsafe(
    { statusCode: 503, message: 'update_required' },
    { status: 503, headers: { 'retry-after': '3600' } },
  ),
);
