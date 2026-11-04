import type { VerifiedIdentity } from "@authentication/identity-session-reader.port";

/** Framework-independent session contract, also used as the Nest provider token. */
export abstract class IdentitySessions {
  abstract verify(proof: string): Promise<VerifiedIdentity | null>;
}
