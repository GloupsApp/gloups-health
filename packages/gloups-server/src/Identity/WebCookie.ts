import { Array as Arr, Option, String as Str } from 'effect';
import type { HttpServerRequest } from 'effect/http';

type Sent = Pick<HttpServerRequest.HttpServerRequest, 'method' | 'headers'>;

/**
 * The cookie both sites read when the web lives beside the API, such as
 * gloups.app for my.gloups.app and api.gloups.app. None on one host, as in
 * development, where a host's cookie already reaches every port.
 */
export function sharedCookieDomain({ api, web }: { readonly api: URL; readonly web: URL }): Option.Option<string> {
  if (api.hostname === web.hostname) return Option.none();
  const parent = Arr.join(Str.split(web.hostname, '.').slice(1), '.');
  return Str.includes(parent, '.') && Str.endsWith(api.hostname, `.${parent}`) ? Option.some(parent) : Option.none();
}

/**
 * Whether the web itself sent this request, so that the cookie on it counts. A
 * browser adds the cookie whichever site asks, and names that site in `Origin`.
 * It leaves `Origin` out when a page reads from its own site, and then only
 * reading is allowed. It never leaves it out of a WebSocket.
 */
export function isFromWeb({ request, web }: { readonly request: Sent; readonly web: Option.Option<URL> }): boolean {
  if (Option.isNone(web)) return false;
  const { origin, upgrade } = request.headers;
  if (origin !== undefined) return origin === web.value.origin;
  return upgrade === undefined && (request.method === 'GET' || request.method === 'HEAD');
}
