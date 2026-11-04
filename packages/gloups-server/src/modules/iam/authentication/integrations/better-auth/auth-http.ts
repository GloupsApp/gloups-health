import { isIP } from "node:net";

import { API_CONFIG } from "@api/api-config.module";
import type { ApiConfig } from "@api/config";
import { BetterAuthService } from "@authentication/integrations/better-auth/better-auth.service";
import { authErrorSchema } from "@gloups/shared/contracts";
import { Inject, Injectable } from "@nestjs/common";
import type { NodeRequest, NodeResponse } from "@nestjs/platform-node";
import { OperationalTelemetry } from "@observability/public";
import { fromNodeHeaders } from "better-auth/node";
import { z } from "zod";

const AUTH_ROUTES = new Set([
  "GET /api/auth/ok",
  "GET /api/auth/get-session",
  "GET /api/auth/providers",
  "GET /api/auth/methods",
  "GET /api/auth/expo-authorization-proxy",
  "GET /api/auth/error",
  "GET /api/auth/verify-email",
  "POST /api/auth/sign-up/email",
  "POST /api/auth/sign-in/email",
  "POST /api/auth/sign-in/social",
  "POST /api/auth/link-social",
  "POST /api/auth/methods/password",
  "POST /api/auth/methods/unlink",
  "POST /api/auth/revoke-sessions",
  "POST /api/auth/provider-notifications/apple",
  "POST /api/auth/provider-notifications/google",
  "POST /api/auth/sign-out",
  "POST /api/auth/send-verification-email",
  "POST /api/auth/request-password-reset",
  "POST /api/auth/reset-password",
]);

const BODY_LIMIT = 65_536;

const authenticationUnavailable = async (
  response: NodeResponse,
  result?: Response
) => {
  await result?.body?.cancel();
  response.status(503).json({
    code: "SERVICE_UNAVAILABLE",
    message: "Authentication is temporarily unavailable",
  });
};

const clientIp = (request: NodeRequest, config: ApiConfig) => {
  const peer = request.socket.remoteAddress ?? "127.0.0.1";

  if (
    !config.TRUST_CLOUDFLARE_PROXY ||
    !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(peer)
  ) {
    return peer;
  }

  const forwarded = z
    .string()
    .refine((value) => isIP(value) !== 0)
    .safeParse(request.headers["cf-connecting-ip"]);

  return forwarded.success ? forwarded.data : peer;
};

const isAuthRoute = (method: string, pathname: string) => {
  const route = `${method} ${pathname}`;

  return (
    AUTH_ROUTES.has(route) ||
    (method === "GET" &&
      /^\/api\/auth\/reset-password\/[^/]+$/u.test(pathname)) ||
    (["GET", "POST"].includes(method) &&
      /^\/api\/auth\/callback\/(?:apple|google)$/u.test(pathname))
  );
};

@Injectable()
export class BetterAuthHttp {
  private readonly auth: BetterAuthService;
  protected readonly config: ApiConfig;
  private readonly telemetry: OperationalTelemetry;

  constructor(
    @Inject(BetterAuthService) auth: BetterAuthService,
    @Inject(API_CONFIG) config: ApiConfig,
    @Inject(OperationalTelemetry) telemetry: OperationalTelemetry
  ) {
    this.auth = auth;
    this.config = config;
    this.telemetry = telemetry;
  }

  async handle(request: NodeRequest, response: NodeResponse, next: () => void) {
    const { auth, config } = this;
    const method = request.method ?? "GET";
    const url = new URL(request.url ?? "/", config.API_URL);

    if (!url.pathname.startsWith("/api/auth/")) {
      next();

      return;
    }

    if (!isAuthRoute(method, url.pathname)) {
      response
        .status(404)
        .json({ code: "NOT_FOUND", message: "Unknown authentication route" });

      return;
    }

    try {
      const chunks: Buffer[] = [];
      let size = 0;

      for await (const chunk of request) {
        const bytes = Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(String(chunk));

        size += bytes.length;

        if (size > BODY_LIMIT) {
          response.status(413).json({
            code: "BODY_TOO_LARGE",
            message: "Request body too large",
          });

          return;
        }

        chunks.push(bytes);
      }

      const headers = fromNodeHeaders(request.headers);
      headers.set("x-gloups-client-ip", clientIp(request, config));
      const body = Buffer.concat(chunks);

      const options: RequestInit = { headers, method };

      if (body.length > 0) {
        if (
          url.pathname === "/api/auth/provider-notifications/google" &&
          headers.get("content-type")?.split(";")[0] ===
            "application/secevent+jwt"
        ) {
          headers.set("content-type", "application/json");
          options.body = JSON.stringify({ token: body.toString("utf-8") });
        } else {
          options.body = new Uint8Array(body);
        }
      }

      const result = await auth.handle(new Request(url, options));

      // APIError responses remain handled by the SDK even with throw enabled.
      // Treat server failures as operational errors without forwarding their bodies.
      if (result.status >= 500) {
        this.telemetry.failure("authentication");
        await authenticationUnavailable(response, result);

        return;
      }

      response.statusCode = result.status;

      for (const [name, value] of result.headers) {
        if (name !== "set-cookie") {
          response.setHeader(name, value);
        }
      }

      const cookies = result.headers.getSetCookie();

      if (cookies.length > 0) {
        response.setHeader("set-cookie", cookies);
      }

      if (result.status === 429) {
        response.setHeader(
          "Retry-After",
          result.headers.get("x-retry-after") ?? "60"
        );
        response.end(
          JSON.stringify(
            authErrorSchema.parse({
              code: "TOO_MANY_REQUESTS",
              message: "Please wait before trying again.",
            })
          )
        );

        return;
      }

      response.end(Buffer.from(await result.arrayBuffer()));
    } catch (error) {
      this.telemetry.failure(
        "authentication",
        error instanceof Error ? error : undefined
      );
      await authenticationUnavailable(response);
    }
  }
}
