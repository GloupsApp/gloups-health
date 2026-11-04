import type { GloupsAccount } from "@accounts/gloups-account";

export abstract class AccountRepository {
  /** Atomically returns the existing binding or creates it, including under concurrent first access. */
  abstract resolve(
    identityId: string,
    candidateId: string
  ): Promise<GloupsAccount>;
}
