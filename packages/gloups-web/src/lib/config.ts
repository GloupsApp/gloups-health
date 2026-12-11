import { Array as Arr, pipe, String as Str } from "effect";

/** Where the browser reaches the API, such as https://api.gloups.app. */
export const API_URL: string =
  import.meta.env.VITE_GLOUPS_API_URL || "http://localhost:3000";

export type SocialProvider = "google" | "apple";

const isSocialProvider = (name: string): name is SocialProvider =>
  name === "google" || name === "apple";

/** The social sign-ins the API is set up for on the web. Each needs its own web credentials there. */
export const SOCIAL_PROVIDERS: readonly SocialProvider[] = pipe(
  import.meta.env.VITE_GLOUPS_SOCIAL || "",
  Str.split(","),
  Arr.map((name) => Str.trim(name)),
  Arr.filter(isSocialProvider)
);
