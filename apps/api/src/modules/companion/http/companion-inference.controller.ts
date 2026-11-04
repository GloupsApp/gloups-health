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
import { ChangeConversationCommand } from "@companion/application/commands/change-conversation.command";
import { GenerateBriefCommand } from "@companion/application/commands/generate-brief.command";
import { GetBriefQuery } from "@companion/application/queries/get-brief.query";
import { GetConversationQuery } from "@companion/application/queries/get-conversation.query";
import { LOCAL_APPLE_HEALTH_IMPORTS } from "@companion/http/apple-health.controller";
import { readBoundedJson } from "@companion/http/companion-json";
import { LOCAL_SYNTHETIC_COMPANION } from "@companion/http/companion-sharing.controller";
import {
  briefRequestSchema,
  briefViewSchema,
  conversationChangeSchema,
  conversationParamsSchema,
  conversationViewSchema,
  inferenceContextParamsSchema,
} from "@gloups/contracts";
import type { AppleHealthDay } from "@gloups/contracts";
import {
  Controller,
  Get,
  Inject,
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

@Controller("api/companion/inference")
@UseGuards(AccountAdmissionGuard)
@ApiAccountAccess()
export class CompanionInferenceController {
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

  @Get("brief/:date/:timeZone")
  @ExistingAccountOnly()
  @ApiContractOperation({ operationId: "getCompanionBrief" })
  @ApiParam({ name: "date", schema: { format: "date", type: "string" } })
  @ApiParam({ name: "timeZone", schema: { type: "string" } })
  @ApiOkResponse({
    description: "Current synthetic brief or request state",
    schema: apiSchemaRef("BriefView"),
  })
  @ApiErrorResponses(404)
  @SerializeOptions({ schema: briefViewSchema })
  brief(
    @Req() request: AccountRequest,
    @Param({ schema: inferenceContextParamsSchema }) selection: AppleHealthDay
  ) {
    if (!this.enabled) {
      return { state: "disabled" };
    }

    return this.queries.execute(
      new GetBriefQuery(
        accountOwner(request),
        selection,
        this.appleHealthEnabled
      )
    );
  }

  @Post("brief")
  @ExistingAccountOnly()
  @ApiContractOperation({ operationId: "generateCompanionBrief" })
  @ApiBody({ schema: apiSchemaRef("BriefRequest") })
  @ApiCreatedResponse({
    description: "Synthetic brief or request state",
    schema: apiSchemaRef("BriefView"),
  })
  @ApiErrorResponses(404, 409, 413)
  @SerializeOptions({ schema: briefViewSchema })
  async generate(@Req() request: AccountRequest) {
    const input = await readBoundedJson(request, 1024, briefRequestSchema);

    return this.commands.execute(
      new GenerateBriefCommand(
        accountOwner(request),
        input,
        this.appleHealthEnabled
      )
    );
  }

  @Get("conversation/:briefRequestId")
  @ExistingAccountOnly()
  @ApiContractOperation({ operationId: "getCompanionConversation" })
  @ApiParam({
    name: "briefRequestId",
    schema: { format: "uuid", type: "string" },
  })
  @ApiOkResponse({
    description: "Saved synthetic conversation or its availability",
    schema: apiSchemaRef("ConversationView"),
  })
  @ApiErrorResponses(404)
  @SerializeOptions({ schema: conversationViewSchema })
  conversation(
    @Req() request: AccountRequest,
    @Param({ schema: conversationParamsSchema }) {
      briefRequestId,
    }: { briefRequestId: string }
  ) {
    if (!this.enabled) {
      return { state: "disabled" };
    }

    return this.queries.execute(
      new GetConversationQuery(
        accountOwner(request),
        briefRequestId,
        this.appleHealthEnabled
      )
    );
  }

  @Post("conversation/:briefRequestId")
  @ExistingAccountOnly()
  @ApiContractOperation({ operationId: "changeCompanionConversation" })
  @ApiParam({
    name: "briefRequestId",
    schema: { format: "uuid", type: "string" },
  })
  @ApiBody({ schema: apiSchemaRef("ConversationChange") })
  @ApiCreatedResponse({
    description: "Synthetic conversation after the requested change",
    schema: apiSchemaRef("ConversationView"),
  })
  @ApiErrorResponses(404, 409, 413)
  @SerializeOptions({ schema: conversationViewSchema })
  async changeConversation(
    @Req() request: AccountRequest,
    @Param({ schema: conversationParamsSchema }) {
      briefRequestId,
    }: { briefRequestId: string }
  ) {
    const change = await readBoundedJson(
      request,
      4096,
      conversationChangeSchema
    );

    return this.commands.execute(
      new ChangeConversationCommand(
        accountOwner(request),
        briefRequestId,
        change,
        this.appleHealthEnabled
      )
    );
  }
}
