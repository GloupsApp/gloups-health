import { String as Str } from "effect";

interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

/**
 * The API answers under this site's own /api, so the session cookie is
 * first-party and no page needs CORS. Everything else is a built file.
 */
export default {
  fetch(
    request: Request,
    env: { readonly API: Fetcher; readonly ASSETS: Fetcher }
  ) {
    return Str.startsWith(new URL(request.url).pathname, "/api/")
      ? env.API.fetch(request)
      : env.ASSETS.fetch(request);
  },
};
