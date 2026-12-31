import * as RpcMiddleware from 'effect/rpc/RpcMiddleware';
import * as Schema from 'effect/Schema';

import { CurrentPerson } from './CurrentPerson.context.ts';

/** The request carries no live session. */
export class Unauthorized extends Schema.TaggedError<Unauthorized, { readonly brand: unique symbol }>()(
  'Unauthorized',
  {},
) {}

/** Signs a request in, from the app's bearer token or the web's cookie. The server implements it. */
export class Session extends RpcMiddleware.Service<Session, { provides: CurrentPerson }>()('Gloups/Session', {
  error: Unauthorized,
}) {}
