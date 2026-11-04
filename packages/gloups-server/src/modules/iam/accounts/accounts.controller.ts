import {
  AccountAdmissionGuard,
  accountIdentity,
} from "@accounts/account-admission.guard";
import type { AccountRequest } from "@accounts/account-admission.guard";
import { GetCurrentAccountQuery } from "@accounts/queries/get-current-account.query";
import {
  ApiAccountAccess,
  ApiContractOperation,
  apiSchemaRef,
} from "@api/openapi";
import {
  accountQuerySchema,
  accountViewSchema,
} from "@gloups/shared/contracts";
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
import { ApiOkResponse } from "@nestjs/swagger";
import { z } from "zod";

const accountResponseContainerSchema = z.looseObject({});

@Controller("api/me")
@UseGuards(AccountAdmissionGuard)
@ApiAccountAccess()
export class AccountController {
  private readonly queries: QueryBus;
  constructor(@Inject(QueryBus) queries: QueryBus) {
    this.queries = queries;
  }
  @Get()
  @ApiContractOperation({
    operationId: "getCurrentAccount",
    summary: "Retrieve the account owned by the verified session",
  })
  @ApiOkResponse({
    description: "Current account",
    schema: apiSchemaRef("AccountView"),
  })
  @SerializeOptions({ schema: accountViewSchema })
  async get(
    @Req()
    request: AccountRequest,
    @Query({ schema: accountQuerySchema }) _query: Record<string, never>
  ) {
    const result = await this.queries.execute(
      new GetCurrentAccountQuery(accountIdentity(request))
    );

    // The native serializer skips primitives/null/files and treats arrays as
    // lists of responses. This endpoint's contract requires one account object.
    if (
      result instanceof StreamableFile ||
      !accountResponseContainerSchema.safeParse(result).success
    ) {
      throw new Error("Invalid account response");
    }

    return result;
  }
}
