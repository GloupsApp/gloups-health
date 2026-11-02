import type { VerifiedIdentity } from "@authentication/public";

export interface AccountOwner {
  readonly accountId: string;
}

export interface AdmittedAccount {
  readonly identity: VerifiedIdentity;
  readonly owner: AccountOwner;
}
