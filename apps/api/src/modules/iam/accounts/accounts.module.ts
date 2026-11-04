import { AccountAdmissionGuard } from "@accounts/account-admission.guard";
import { AccountReader } from "@accounts/account-reader.port";
import { AccountRepository } from "@accounts/account-repository.port";
import { AccountController } from "@accounts/accounts.controller";
import { ResolveAccountHandler } from "@accounts/commands/resolve-account.handler";
import { DrizzleAccountRepository } from "@accounts/drizzle-account.repository";
import { GetCurrentAccountHandler } from "@accounts/queries/get-current-account.handler";
import { GetExistingAccountHandler } from "@accounts/queries/get-existing-account.handler";
import { AuthenticationModule } from "@authentication/authentication.module";
import { Module, StandardSchemaValidationPipe } from "@nestjs/common";

@Module({
  controllers: [AccountController],
  exports: [AccountAdmissionGuard],
  imports: [AuthenticationModule],
  providers: [
    AccountAdmissionGuard,
    StandardSchemaValidationPipe,
    DrizzleAccountRepository,
    { provide: AccountRepository, useExisting: DrizzleAccountRepository },
    { provide: AccountReader, useExisting: DrizzleAccountRepository },
    GetCurrentAccountHandler,
    GetExistingAccountHandler,
    ResolveAccountHandler,
  ],
})
export class AccountsModule {}
