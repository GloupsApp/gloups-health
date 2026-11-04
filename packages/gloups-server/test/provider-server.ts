// Disposable provider transport for Army. This entry point is never used by main.ts.
import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { SyntheticBetterAuthService } from "@api-test/synthetic-auth.service";
import {
  audience,
  authorizations,
  issuer,
  jwks,
  privateKey,
} from "@api-test/synthetic-provider";
import { API_CONFIG } from "@api/api-config.module";
import { AppModule } from "@api/app.module";
import type { ApiConfig } from "@api/config";
import {
  configureHttpApplication,
  httpApplicationOptions,
} from "@api/http-application";
import { BetterAuthService } from "@authentication/integrations/better-auth/better-auth.service";
import { PROVIDER_KEYS } from "@authentication/integrations/better-auth/provider-notification-verifier";
import type { ProviderKeys } from "@authentication/integrations/better-auth/provider-notification-verifier";
import { NodeAdapter } from "@nestjs/platform-node";
import type {
  NestNodeApplication,
  NodeRequest,
  NodeResponse,
} from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { SignJWT } from "jose";
import { z } from "zod";

const fixture = await Test.createTestingModule({ imports: [AppModule] })
  .overrideProvider(PROVIDER_KEYS)
  .useValue({ apple: jwks, google: jwks } satisfies ProviderKeys)
  .overrideProvider(BetterAuthService)
  .useClass(SyntheticBetterAuthService)
  .compile();

const app = fixture.createNestApplication<NestNodeApplication>(
  new NodeAdapter(),
  httpApplicationOptions
);

const config = app.get<ApiConfig>(API_CONFIG);

configureHttpApplication(app);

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
