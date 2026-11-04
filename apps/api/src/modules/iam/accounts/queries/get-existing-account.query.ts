import type { AdmittedAccount } from "@accounts/admitted-account";
import { Query } from "@nestjs/cqrs";

export class GetExistingAccountQuery extends Query<AdmittedAccount> {
  readonly proof: string;

  constructor(proof: string) {
    super();
    this.proof = proof;
  }
}
