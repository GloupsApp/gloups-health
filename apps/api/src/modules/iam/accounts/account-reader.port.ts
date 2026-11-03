import type { GloupsAccount } from "@accounts/gloups-account";

export abstract class AccountReader {
  abstract findByIdentity(identityId: string): Promise<GloupsAccount | null>;
}
