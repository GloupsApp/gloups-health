import {
  AccountAdmissionGuard,
  accountOwner,
  ExistingAccountOnly,
} from "@accounts/public";
import type { AccountRequest } from "@accounts/public";
import {
  ApiAccountAccess,
  ApiContractOperation,
  ApiErrorResponses,
  apiSchemaRef,
} from "@api/openapi";
import { ChangeSharingCommand } from "@companion/application/commands/change-sharing.command";
import { GetInferenceContextQuery } from "@companion/application/queries/get-inference-context.query";
import { GetSharingQuery } from "@companion/application/queries/get-sharing.query";
import { LOCAL_APPLE_HEALTH_IMPORTS } from "@companion/http/apple-health.controller";
import { readBoundedJson } from "@companion/http/companion-json";
import {
  inferenceContextParamsSchema,
  inferenceContextSchema,
  sharingChangeSchema,
  sharingViewSchema,
} from "@gloups/contracts";
import type { AppleHealthDay } from "@gloups/contracts";
import {
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  SerializeOptions,
  UseGuards,
} from "@nestjs/common";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import {
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiParam,
} from "@nestjs/swagger";

export const LOCAL_SYNTHETIC_COMPANION = Symbol("LOCAL_SYNTHETIC_COMPANION");

@Controller("api/companion/sharing")
@UseGuards(AccountAdmissionGuard)
@ApiAccountAccess()
export class CompanionSharingController {
  private readonly commands: CommandBus;
  private readonly queries: QueryBus;
  private readonly enabled: boolean;
  private readonly appleHealthEnabled: boolean;

  constructor(
    @Inject(CommandBus) commands: CommandBus,
    @Inject(QueryBus) queries: QueryBus,
    @Inject(LOCAL_SYNTHETIC_COMPANION) enabled: boolean,
    @Inject(LOCAL_APPLE_HEALTH_IMPORTS) appleHealthEnabled: boolean
  ) {
    this.commands = commands;
    this.queries = queries;
    this.enabled = enabled;
    this.appleHealthEnabled = appleHealthEnabled;
  }

  @Get()
  @ExistingAccountOnly()
  @ApiContractOperation({ operationId: "getCompanionSharing" })
  @ApiOkResponse({
    description: "Current processing scope and permission generation",
    schema: apiSchemaRef("SharingView"),
  })
  @ApiErrorResponses(404)
  @SerializeOptions({ schema: sharingViewSchema })
  get(@Req() request: AccountRequest) {
    if (!this.enabled) {
      return { state: "unavailable" };
    }

    return this.queries.execute(new GetSharingQuery(accountOwner(request)));
  }

  @Get("context/:date/:timeZone")
  @ExistingAccountOnly()
  @ApiContractOperation({ operationId: "previewCompanionContext" })
  @ApiParam({ name: "date", schema: { format: "date", type: "string" } })
  @ApiParam({ name: "timeZone", schema: { type: "string" } })
  @ApiOkResponse({
    description:
      "Bounded context and source references for the synthetic processor",
    schema: apiSchemaRef("InferenceContext"),
  })
  @ApiErrorResponses(404)
  @SerializeOptions({ schema: inferenceContextSchema })
  context(
    @Req() request: AccountRequest,
    @Param({ schema: inferenceContextParamsSchema }) selection: AppleHealthDay
  ) {
    if (!this.enabled) {
      return { ...selection, state: "unavailable" };
    }

    return this.queries.execute(
      new GetInferenceContextQuery(
        accountOwner(request),
        selection,
        this.appleHealthEnabled
      )
    );
  }

  @Post()
  @ExistingAccountOnly()
  @ApiContractOperation({ operationId: "changeCompanionSharing" })
  @ApiBody({ schema: apiSchemaRef("SharingChange") })
  @ApiCreatedResponse({
    description: "Committed permission or current permission after a retry",
    schema: apiSchemaRef("SharingView"),
  })
  @ApiErrorResponses(404, 409, 413)
  @SerializeOptions({ schema: sharingViewSchema })
  async change(@Req() request: AccountRequest) {
    if (!this.enabled) {
      throw new NotFoundException();
    }

    const change = await readBoundedJson(request, 1024, sharingChangeSchema);

    return this.commands.execute(
      new ChangeSharingCommand(accountOwner(request), change)
    );
  }
}
