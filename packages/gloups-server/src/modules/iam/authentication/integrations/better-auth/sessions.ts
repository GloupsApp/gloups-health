import type { IdentitySessions } from "@authentication/identity-sessions.port";
import { BetterAuthService } from "@authentication/integrations/better-auth/better-auth.service";
import { Inject, Injectable } from "@nestjs/common";

@Injectable()
export class BetterAuthSessions implements IdentitySessions {
  private readonly auth: BetterAuthService;
  constructor(@Inject(BetterAuthService) auth: BetterAuthService) {
    this.auth = auth;
  }
  async verify(proof: string) {
    if (!proof) {
      return null;
    }

    const session = await this.auth.getSession(new Headers({ cookie: proof }));

    if (!session) {
      return null;
    }

    return {
      email: session.user.email,
      emailVerified: session.user.emailVerified,
      id: session.user.id,
      name: session.user.name,
    };
  }
}
