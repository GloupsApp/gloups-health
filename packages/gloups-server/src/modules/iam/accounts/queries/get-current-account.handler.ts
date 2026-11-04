import { AccountAccessError } from "@accounts/account-access-error";
import { AccountReader } from "@accounts/account-reader.port";
import type { CurrentAccount } from "@accounts/current-account";
import { GetCurrentAccountQuery } from "@accounts/queries/get-current-account.query";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetCurrentAccountQuery)
export class GetCurrentAccountHandler implements IQueryHandler<GetCurrentAccountQuery> {
  private readonly accounts: AccountReader;

  constructor(@Inject(AccountReader) accounts: AccountReader) {
    this.accounts = accounts;
  }

  async execute({ identity }: GetCurrentAccountQuery): Promise<CurrentAccount> {
    if (!identity.emailVerified) {
      throw new AccountAccessError("EMAIL_UNVERIFIED");
    }

    const account = await this.accounts.findByIdentity(identity.id);

    if (!account) {
      throw new Error("Account binding unavailable");
    }

    return {
      account: { id: account.id },
      user: {
        email: identity.email,
        emailVerified: true,
        name: identity.name,
      },
    };
  }
}
