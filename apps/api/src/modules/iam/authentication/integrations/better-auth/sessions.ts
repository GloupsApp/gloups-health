import type { IdentitySessionReader } from "@authentication/identity-session-reader.port";
import type { IdentitySessions } from "@authentication/identity-sessions.port";
import { BetterAuthService } from "@authentication/integrations/better-auth/better-auth.service";
import { Inject, Injectable } from "@nestjs/common";

@Injectable()
export class BetterAuthSessions
  implements IdentitySessions, IdentitySessionReader
{
  private readonly auth: BetterAuthService;
  constructor(@Inject(BetterAuthService) auth: BetterAuthService) {
    this.auth = auth;
  }
  verify(proof: string) {
    return this.lookup(proof, true);
  }

  inspect(proof: string) {
    return this.lookup(proof, false);
  }

  private async lookup(proof: string, renew: boolean) {
    if (!proof) {
      return null;
    }

    const session = await this.auth.getSession(
      new Headers({ cookie: proof }),
      renew
    );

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
