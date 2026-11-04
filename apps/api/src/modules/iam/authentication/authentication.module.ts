import { ApiConfigModule } from "@api/api-config.module";
import { IdentitySessionReader } from "@authentication/identity-session-reader.port";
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
import { Inject, Module, RequestMethod } from "@nestjs/common";
import type { MiddlewareConsumer, NestModule } from "@nestjs/common";
import { ObservabilityModule } from "@observability/public";

@Module({
  exports: [IdentitySessions, IdentitySessionReader],
  imports: [ApiConfigModule, ObservabilityModule],
  providers: [
    { provide: IdentitySessions, useExisting: BetterAuthSessions },
    { provide: IdentitySessionReader, useExisting: BetterAuthSessions },
    { provide: PROVIDER_KEYS, useFactory: createProviderKeys },
    BetterAuthHttp,
    BetterAuthService,
    BetterAuthSessions,
    DrizzleSecurityRepository,
    HttpEmailDelivery,
    ProviderNotificationVerifier,
  ],
})
export class AuthenticationModule implements NestModule {
  private readonly http: BetterAuthHttp;
  constructor(@Inject(BetterAuthHttp) http: BetterAuthHttp) {
    this.http = http;
  }

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(this.http.handle.bind(this.http)).forRoutes({
      method: RequestMethod.ALL,
      path: "api/auth/{*path}",
    });
  }
}
