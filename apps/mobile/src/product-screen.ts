import type { ProductScreen } from "@gloups/observability/mobile/posthog";

/** Labels describe authored routes, never callback values or search parameters. */
export const productScreenForSegments = (
  segments: readonly string[]
): ProductScreen | undefined => {
  const [route] = segments;

  if (segments.length === 0 || (segments.length === 1 && route === "index")) {
    return "account";
  }

  if (
    segments.length === 1 &&
    (route === "verified" || route === "reset-password")
  ) {
    return route;
  }

  if (segments.length === 2 && route === "auth-complete") {
    return "auth-complete";
  }

  return undefined;
};
