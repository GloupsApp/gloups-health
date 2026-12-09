/** Where the browser reaches the API, such as https://api.gloups.app. */
export const API_URL: string =
  import.meta.env.VITE_GLOUPS_API_URL || "http://localhost:3000";

export type SocialProvider = "google" | "apple";

const isSocialProvider = (name: string): name is SocialProvider =>
  name === "google" || name === "apple";

/** The social sign-ins the API is set up for on the web. Each needs its own web credentials there. */
export const SOCIAL_PROVIDERS: readonly SocialProvider[] = (
  import.meta.env.VITE_GLOUPS_SOCIAL || ""
)
  .split(",")
  .map((name) => name.trim())
  .filter(isSocialProvider);
