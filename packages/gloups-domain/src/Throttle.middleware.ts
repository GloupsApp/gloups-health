import * as RpcMiddleware from 'effect/rpc/RpcMiddleware';
import * as Schema from 'effect/Schema';

import type { CurrentPerson } from './CurrentPerson.context.ts';

/** This person asked too often: the same request passes in a minute. */
export class Throttled extends Schema.TaggedError<Throttled, { readonly brand: unique symbol }>()(
  'Throttled',
  {},
  { httpApiStatus: 429 },
) {}

/**
 * Limits how often one person can send a command or ask a question: a client
 * that loops would otherwise fill our storage. It goes after `Session`, which
 * says who asks. Every command shares one address, so the server, which
 * implements it, tells them apart by the call's own name.
 */
export class Throttle extends RpcMiddleware.Service<Throttle, { requires: CurrentPerson }>()('Gloups/Throttle', {
  error: Throttled,
}) {}
