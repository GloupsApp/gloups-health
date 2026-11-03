import { AccountAccessError } from "@accounts/account-access-error";
import type { AdmittedAccount } from "@accounts/admitted-account";
import { ResolveAccountCommand } from "@accounts/commands/resolve-account.command";
import type { VerifiedIdentity } from "@authentication/public";
import { accountQuerySchema } from "@gloups/contracts";
import {
  BadRequestException,
  Inject,
  Injectable,
  StandardSchemaValidationPipe,
} from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import { CommandBus } from "@nestjs/cqrs";
import type { NodeRequest } from "@nestjs/platform-node";

const ADMITTED_ACCOUNT = Symbol("ADMITTED_ACCOUNT");

export type AccountRequest = NodeRequest & {
  [ADMITTED_ACCOUNT]?: AdmittedAccount;
};

const admittedAccount = (request: AccountRequest): AdmittedAccount => {
  const admitted = request[ADMITTED_ACCOUNT];

  if (!admitted) {
    throw new AccountAccessError("AUTH_REQUIRED");
  }

  return admitted;
};

export const accountIdentity = (request: AccountRequest): VerifiedIdentity =>
  admittedAccount(request).identity;

export const accountOwner = (request: AccountRequest) =>
  admittedAccount(request).owner;

@Injectable()
export class AccountAdmissionGuard implements CanActivate {
  private readonly commands: CommandBus;
  private readonly validation: StandardSchemaValidationPipe;
  constructor(
    @Inject(CommandBus) commands: CommandBus,
    @Inject(StandardSchemaValidationPipe)
    validation: StandardSchemaValidationPipe
  ) {
    this.commands = commands;
    this.validation = validation;
  }
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AccountRequest>();

    // The native pipe removes these keys before validation; the strict empty
    // account query must reject them before they could become an empty query.
    if (
      ["__proto__", "prototype", "constructor"].some((key) =>
        Object.hasOwn(request.query, key)
      )
    ) {
      throw new BadRequestException();
    }

    // Guards run before parameter pipes: validate before the provisioning command.
    await this.validation.transform(request.query, {
      schema: accountQuerySchema,
      type: "query",
    });
    request[ADMITTED_ACCOUNT] = await this.commands.execute<
      ResolveAccountCommand,
      AdmittedAccount
    >(new ResolveAccountCommand(request.headers.cookie ?? ""));

    return true;
  }
}
