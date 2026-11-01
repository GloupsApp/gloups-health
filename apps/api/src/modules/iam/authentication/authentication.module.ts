import { ApiConfigModule } from "@api/api-config.module";
import { AuthenticationHttp } from "@authentication/authentication-http.port";
import { AuthenticationMiddleware } from "@authentication/authentication.middleware";
import { IdentitySessions } from "@authentication/identity-sessions.port";
import { BetterAuthHttp } from "@authentication/integrations/better-auth/auth-http";
import { BetterAuthService } from "@authentication/integrations/better-auth/better-auth.service";
import { DrizzleSecurityRepository } from "@authentication/integrations/better-auth/drizzle-security.repository";
import {
  createProviderKeys,
  PROVIDER_KEYS,
  ProviderNotificationVerifier,
} from "@authentication/integrations/better-auth/provider-notification-verifier";
import { BetterAuthSessions } from "@authentication/integrations/better-auth/sessions";
import { HttpEmailDelivery } from "@authentication/integrations/email/http-email.delivery";
import { Module, RequestMethod } from "@nestjs/common";
import type { MiddlewareConsumer, NestModule } from "@nestjs/common";
import { ObservabilityModule } from "@observability/public";

@Module({
  exports: [IdentitySessions],
  imports: [ApiConfigModule, ObservabilityModule],
  providers: [
    { provide: AuthenticationHttp, useExisting: BetterAuthHttp },
    { provide: IdentitySessions, useExisting: BetterAuthSessions },
    { provide: PROVIDER_KEYS, useFactory: createProviderKeys },
    AuthenticationMiddleware,
    BetterAuthHttp,
    BetterAuthService,
    BetterAuthSessions,
    DrizzleSecurityRepository,
    HttpEmailDelivery,
    ProviderNotificationVerifier,
  ],
})
export class AuthenticationModule implements NestModule {
  // oxlint-disable-next-line class-methods-use-this -- NestModule requires an instance configure hook.
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AuthenticationMiddleware).forRoutes({
      method: RequestMethod.ALL,
      path: "api/auth/{*path}",
    });
  }
}
