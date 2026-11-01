// Disposable provider transport for Army. This entry point is never used by main.ts.
import "reflect-metadata";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";

import { SyntheticBetterAuthService } from "@api-test/synthetic-auth.service";
import {
  audience,
  authorizations,
  issuer,
  jwks,
  privateKey,
} from "@api-test/synthetic-provider";
import { AppModule } from "@api/app.module";
import { ApiConfig } from "@api/config";
import {
  configureHttpApplication,
  httpApplicationOptions,
} from "@api/http-application";
import { BetterAuthHttp } from "@authentication/integrations/better-auth/auth-http";
import { BetterAuthService } from "@authentication/integrations/better-auth/better-auth.service";
import { PROVIDER_KEYS } from "@authentication/integrations/better-auth/provider-notification-verifier";
import type { ProviderKeys } from "@authentication/integrations/better-auth/provider-notification-verifier";
import { Injectable } from "@nestjs/common";
import { NodeAdapter } from "@nestjs/platform-node";
import type {
  NestNodeApplication,
  NodeRequest,
  NodeResponse,
} from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { SignJWT } from "jose";
import { z } from "zod";

const mobileIdentity = randomUUID();

@Injectable()
class SyntheticBetterAuthHttp extends BetterAuthHttp {
  override async handle(
    request: NodeRequest,
    response: NodeResponse,
    next: () => void
  ) {
    const { config } = this;
    const url = new URL(request.url ?? "/", config.API_URL);

    // Only this disposable fixture supports a local HTTP authorization page.
    // Production keeps the Expo proxy's HTTPS requirement.
    if (url.pathname === "/api/auth/expo-authorization-proxy") {
      const authorization = new URL(
        url.searchParams.get("authorizationURL") ?? "invalid"
      );

      assert.equal(authorization.origin, config.API_URL);
      assert.equal(authorization.pathname, "/__fixture/authorize");
      const state = authorization.searchParams.get("state");
      assert.ok(state);

      const signature = createHmac("sha256", config.AUTH_SECRET)
        .update(state)
        .digest("base64");

      response.setHeader(
        "set-cookie",
        `gloups.state=${encodeURIComponent(`${state}.${signature}`)}; Path=/; HttpOnly; SameSite=Lax`
      );
      response.status(302).setHeader("location", authorization.toString());
      response.end();

      return;
    }

    await super.handle(request, response, next);
  }
}

const fixture = await Test.createTestingModule({ imports: [AppModule] })
  .overrideProvider(PROVIDER_KEYS)
  .useValue({ apple: jwks, google: jwks } satisfies ProviderKeys)
  .overrideProvider(BetterAuthService)
  .useClass(SyntheticBetterAuthService)
  .overrideProvider(BetterAuthHttp)
  .useClass(SyntheticBetterAuthHttp)
  .compile();

const app = fixture.createNestApplication<NestNodeApplication>(
  new NodeAdapter(),
  httpApplicationOptions
);

const config = app.get(ApiConfig);

configureHttpApplication(app);

app.use((request: NodeRequest, response: NodeResponse, next: () => void) => {
  if (request.url?.startsWith("/api/auth/callback/")) {
    response.once("finish", () => {
      const location = response.getHeader("location");
      const parsed = z.string().safeParse(location);

      const outcome = parsed.success
        ? (new URL(parsed.data, config.API_URL).searchParams.get("error") ??
          "success")
        : "no_redirect";

      process.stderr.write(`Synthetic provider callback: ${outcome}\n`);
    });
  }

  next();
});

app.use((request: NodeRequest, response: NodeResponse, next: () => void) => {
  const url = new URL(request.url ?? "/", config.API_URL);

  if (!url.pathname.startsWith("/__fixture/")) {
    next();

    return;
  }

  void (async () => {
    const provider = z
      .enum(["apple", "google"])
      .parse(url.searchParams.get("provider"));

    if (url.pathname === "/__fixture/sign-event") {
      const payload = z
        .record(z.string(), z.unknown())
        .parse(JSON.parse(url.searchParams.get("payload") ?? "{}"));

      const token = await new SignJWT(payload)
        .setProtectedHeader({ alg: "RS256", kid: "army" })
        .setIssuer(issuer(provider))
        .setAudience(url.searchParams.get("audience") ?? audience(provider))
        .setIssuedAt()
        .setJti(randomUUID())
        .sign(privateKey);

      response.json({ token });

      return;
    }

    if (!url.searchParams.has("email") && !url.searchParams.has("error")) {
      const fields = new URLSearchParams(url.searchParams);
      fields.set("email", `${provider}-${mobileIdentity}@example.test`);
      fields.set("subject", `${provider}-${mobileIdentity}`);

      const hidden = [...fields]
        .map(
          ([name, value]) =>
            `<input type="hidden" name="${name}" value="${value.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}">`
        )
        .join("");

      const label = provider === "apple" ? "Apple" : "Google";
      response.setHeader("content-type", "text/html; charset=utf-8");
      // Form policies also apply to redirects. This synthetic provider's form
      // returns through the registered native callback scheme.
      response.setHeader(
        "content-security-policy",
        "default-src 'none'; base-uri 'none'; form-action 'self' gloups-health:; frame-ancestors 'none'"
      );
      response.end(
        `<html><meta name="viewport" content="width=device-width,initial-scale=1"><body><h1>Synthetic ${label} provider</h1><form>${hidden}<p><button>Use synthetic ${label}</button></p><p><button name="error" value="access_denied">Cancel provider</button></p></form></body></html>`
      );

      return;
    }

    const callback = new URL(
      z.url().parse(url.searchParams.get("redirect_uri"))
    );

    callback.searchParams.set("state", url.searchParams.get("state") ?? "");

    if (url.searchParams.has("error")) {
      callback.searchParams.set(
        "error",
        url.searchParams.get("error") ?? "access_denied"
      );
    } else {
      const email = z.email().parse(url.searchParams.get("email"));
      assert.ok(email.endsWith("@example.test"));
      const code = randomUUID();

      const token = await new SignJWT({
        email: url.searchParams.has("omit_email") ? undefined : email,
        email_verified: url.searchParams.get("unverified") !== "true",
        name: "Army provider",
        nonce: url.searchParams.get("nonce"),
      })
        .setProtectedHeader({ alg: "RS256", kid: "army" })
        .setIssuer(issuer(provider))
        .setAudience(audience(provider))
        .setSubject(z.string().parse(url.searchParams.get("subject")))
        .setIssuedAt(
          Number(url.searchParams.get("iat") ?? Math.floor(Date.now() / 1000))
        )
        .setExpirationTime(
          url.searchParams.get("expired") === "true" ? "-1h" : "5m"
        )
        .sign(privateKey);

      authorizations.set(code, {
        challenge: url.searchParams.get("challenge") ?? "",
        token,
      });
      callback.searchParams.set("code", code);
    }

    response.status(302).setHeader("location", callback.toString());
    response.end();
  })().catch(() =>
    response.status(400).json({ error: "Invalid synthetic provider request" })
  );
});

app.enableShutdownHooks();

await app.listen(config.PORT, config.API_HOST);
