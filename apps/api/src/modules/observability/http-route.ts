const routes = new Set([
  "/healthz",
  "/api/me",
  "/api/telemetry/mobile",
  "/api/companion/inference/brief",
  "/api/auth/ok",
  "/api/auth/get-session",
  "/api/auth/providers",
  "/api/auth/methods",
  "/api/auth/expo-authorization-proxy",
  "/api/auth/error",
  "/api/auth/verify-email",
  "/api/auth/sign-up/email",
  "/api/auth/sign-in/email",
  "/api/auth/sign-in/social",
  "/api/auth/link-social",
  "/api/auth/methods/password",
  "/api/auth/methods/unlink",
  "/api/auth/revoke-sessions",
  "/api/auth/provider-notifications/apple",
  "/api/auth/provider-notifications/google",
  "/api/auth/sign-out",
  "/api/auth/send-verification-email",
  "/api/auth/request-password-reset",
  "/api/auth/reset-password",
]);

const methods = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
]);

export const httpMethod = (method: string | undefined) =>
  methods.has(method ?? "") ? (method ?? "OTHER") : "OTHER";

export const httpRoute = (url: string | undefined) => {
  const path = (url ?? "/").split("?")[0] ?? "/";

  if (routes.has(path)) {
    return path;
  }

  if (/^\/api\/auth\/reset-password\/[^/]+$/u.test(path)) {
    return "/api/auth/reset-password/:token";
  }

  if (/^\/api\/auth\/callback\/(?:apple|google)$/u.test(path)) {
    return "/api/auth/callback/:provider";
  }

  if (/^\/api\/companion\/inference\/brief\/[^/]+\/[^/]+$/u.test(path)) {
    return "/api/companion/inference/brief/:date/:timeZone";
  }

  if (/^\/api\/companion\/inference\/conversation\/[^/]+$/u.test(path)) {
    return "/api/companion/inference/conversation/:briefRequestId";
  }

  return "unmatched";
};
