import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  audience,
  authorizations,
  issuer,
  jwks,
} from "@api-test/synthetic-provider";
import { BetterAuthService } from "@authentication/integrations/better-auth/better-auth.service";
import { Injectable } from "@nestjs/common";
import { jwtVerify } from "jose";
import { z } from "zod";

@Injectable()
export class SyntheticBetterAuthService extends BetterAuthService {
  override async onModuleInit() {
    await super.onModuleInit();
    const { config } = this;
    const context = await this.engine.$context;
    context.socialProviders = context.socialProviders.map((provider) => ({
      ...provider,
      createAuthorizationURL: ({
        state,
        codeVerifier,
        redirectURI,
        idTokenNonce,
      }) => {
        const url = new URL("/__fixture/authorize", config.API_URL);
        url.search = new URLSearchParams({
          challenge: createHash("sha256")
            .update(codeVerifier ?? "")
            .digest("base64url"),
          nonce: idTokenNonce ?? "",
          provider: provider.id,
          redirect_uri: redirectURI,
          state,
        }).toString();

        return Promise.resolve(url);
      },
      getUserInfo: async ({ idToken, expectedIdTokenNonce }) => {
        assert.ok(idToken);

        const { payload } = await jwtVerify(idToken, jwks, {
          algorithms: ["RS256"],
          audience: audience(provider.id),
          issuer: issuer(provider.id),
        });

        assert.equal(payload["nonce"], expectedIdTokenNonce);

        const profile = z
          .object({
            email: z.email().optional(),
            email_verified: z.boolean(),
            name: z.string().default(""),
            sub: z.string(),
          })
          .parse(payload);

        const mapped = await provider.options?.mapProfileToUser?.(payload);
        const email = mapped?.email ?? profile.email;

        if (!email) {
          return null;
        }

        return {
          data: payload,
          user: {
            email,
            emailVerified: profile.email_verified,
            name: profile.name,
          },
        };
      },
      requiresIdTokenNonce: true,
      validateAuthorizationCode: ({ code, codeVerifier }) => {
        const authorization = authorizations.get(code);
        authorizations.delete(code);
        assert.ok(authorization);
        assert.equal(
          createHash("sha256")
            .update(codeVerifier ?? "")
            .digest("base64url"),
          authorization.challenge
        );

        return Promise.resolve({ idToken: authorization.token });
      },
    }));
  }
}
