import { AccountAccessError } from "@accounts/account-access-error";
import { AccountReader } from "@accounts/account-reader.port";
import type { AdmittedAccount } from "@accounts/admitted-account";
import { GetExistingAccountQuery } from "@accounts/queries/get-existing-account.query";
import { IdentitySessionReader } from "@authentication/public";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetExistingAccountQuery)
export class GetExistingAccountHandler implements IQueryHandler<GetExistingAccountQuery> {
  private readonly accounts: AccountReader;
  private readonly sessions: IdentitySessionReader;

  constructor(
    @Inject(AccountReader) accounts: AccountReader,
    @Inject(IdentitySessionReader) sessions: IdentitySessionReader
  ) {
    this.accounts = accounts;
    this.sessions = sessions;
  }

  async execute({ proof }: GetExistingAccountQuery): Promise<AdmittedAccount> {
    const identity = await this.sessions.inspect(proof);

    if (identity === null) {
      throw new AccountAccessError("AUTH_REQUIRED");
    }

    if (!identity.emailVerified) {
      throw new AccountAccessError("EMAIL_UNVERIFIED");
    }

    const account = await this.accounts.findByIdentity(identity.id);

    if (account === null) {
      throw new AccountAccessError("AUTH_REQUIRED");
    }

    return { identity, owner: { accountId: account.id } };
  }
}
