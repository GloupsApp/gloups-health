import type { AdmittedAccount } from "@accounts/admitted-account";
import type { CurrentAccount } from "@accounts/current-account";
import { Query } from "@nestjs/cqrs";

/** The authenticated identity comes from the resolve-account command, never an HTTP owner selector. */
export class GetCurrentAccountQuery extends Query<CurrentAccount> {
  readonly identity: AdmittedAccount["identity"];
  constructor(identity: AdmittedAccount["identity"]) {
    super();
    this.identity = identity;
  }
}
