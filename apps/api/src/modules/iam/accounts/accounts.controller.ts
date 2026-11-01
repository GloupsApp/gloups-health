import {
  AccountAdmissionGuard,
  accountIdentity,
} from "@accounts/account-admission.guard";
import type { AccountRequest } from "@accounts/account-admission.guard";
import type { CurrentAccount } from "@accounts/current-account";
import { GetCurrentAccountQuery } from "@accounts/queries/get-current-account.query";
import { accountQuerySchema, accountViewSchema } from "@gloups/contracts";
import {
  Controller,
  Get,
  Inject,
  Query,
  Req,
  SerializeOptions,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import { QueryBus } from "@nestjs/cqrs";

@Controller("api/me")
@UseGuards(AccountAdmissionGuard)
export class AccountController {
  private readonly queries: QueryBus;
  constructor(@Inject(QueryBus) queries: QueryBus) {
    this.queries = queries;
  }
  @Get()
  @SerializeOptions({ schema: accountViewSchema })
  async get(
    @Req()
    request: AccountRequest,
    @Query({ schema: accountQuerySchema }) _query: Record<string, never>
  ) {
    const result = await this.queries.execute<
      GetCurrentAccountQuery,
      CurrentAccount
    >(new GetCurrentAccountQuery(accountIdentity(request)));

    // The native serializer skips primitives/null/files and treats arrays as
    // lists of responses. This endpoint's contract requires one account object.
    if (
      result === null ||
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Nest's schema serializer bypasses non-objects, so check the query result container first.
      typeof result !== "object" ||
      Array.isArray(result) ||
      result instanceof StreamableFile
    ) {
      throw new Error("Invalid account response");
    }

    return result;
  }
}
