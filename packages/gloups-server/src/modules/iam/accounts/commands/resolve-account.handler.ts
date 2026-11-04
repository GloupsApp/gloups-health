import { randomUUID } from "node:crypto";

import { AccountAccessError } from "@accounts/account-access-error";
import { AccountRepository } from "@accounts/account-repository.port";
import type { AdmittedAccount } from "@accounts/admitted-account";
import { ResolveAccountCommand } from "@accounts/commands/resolve-account.command";
import { IdentitySessions } from "@authentication/public";
import { Inject } from "@nestjs/common";
import { CommandHandler } from "@nestjs/cqrs";
import type { ICommandHandler } from "@nestjs/cqrs";

@CommandHandler(ResolveAccountCommand)
export class ResolveAccountHandler implements ICommandHandler<ResolveAccountCommand> {
  private readonly sessions: IdentitySessions;
  private readonly accounts: AccountRepository;

  constructor(
    @Inject(IdentitySessions) sessions: IdentitySessions,
    @Inject(AccountRepository) accounts: AccountRepository
  ) {
    this.sessions = sessions;
    this.accounts = accounts;
  }

  async execute({ proof }: ResolveAccountCommand): Promise<AdmittedAccount> {
    const identity = await this.sessions.verify(proof);

    if (!identity) {
      throw new AccountAccessError("AUTH_REQUIRED");
    }

    if (!identity.emailVerified) {
      throw new AccountAccessError("EMAIL_UNVERIFIED");
    }

    const account = await this.accounts.resolve(identity.id, randomUUID());

    return { identity, owner: { accountId: account.id } };
  }
}
