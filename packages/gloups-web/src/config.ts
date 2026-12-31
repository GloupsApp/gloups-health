import { Array as Arr, pipe, Schema, String as Str } from "effect";

import { SocialProvider } from "./session/services/web-auth.ts";

/** Where assistants reach the API. The pages themselves call this site's /api. */
export const API_URL: string =
  import.meta.env.VITE_GLOUPS_API_URL || "http://127.0.0.1:3000";

/** The social sign-ins the API is set up for on the web. Each needs its own web credentials there. */
export const SOCIAL_PROVIDERS: readonly SocialProvider[] = pipe(
  import.meta.env.VITE_GLOUPS_SOCIAL || "",
  Str.split(","),
  Arr.map((name) => Str.trim(name)),
  Arr.filter(Schema.is(SocialProvider))
);
