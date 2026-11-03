import { AccountAdmissionGuard, accountOwner } from "@accounts/public";
import type { AccountRequest } from "@accounts/public";
import {
  ApiAccountAccess,
  ApiContractOperation,
  ApiErrorResponses,
  apiSchemaRef,
} from "@api/openapi";
import { ApplyCompanionCommand } from "@companion/application/commands/apply-companion.command";
import { ImportAppleHealthSleepCommand } from "@companion/application/commands/import-apple-health-sleep.command";
import { GetAppleHealthSleepQuery } from "@companion/application/queries/get-apple-health-sleep.query";
import { GetCompanionCommandQuery } from "@companion/application/queries/get-companion-command.query";
import { GetCompanionDayQuery } from "@companion/application/queries/get-companion-day.query";
import { GetCompanionSettingsQuery } from "@companion/application/queries/get-companion-settings.query";
import {
  readBoundedJson,
  readCompanionCommand,
} from "@companion/http/companion-json";
import {
  appleHealthSleepImportSchema,
  appleHealthSleepViewSchema,
  appleHealthTimeZoneSchema,
  companionCommandParamsSchema,
  companionCommandResultSchema,
  companionDayParamsSchema,
  companionDayViewSchema,
  companionSettingsSchema,
} from "@gloups/contracts";
import type {
  CompanionCommandParams,
  CompanionDayParams,
} from "@gloups/contracts";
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

export const LOCAL_APPLE_HEALTH_IMPORTS = Symbol("LOCAL_APPLE_HEALTH_IMPORTS");

@Controller("api/companion")
@UseGuards(AccountAdmissionGuard)
@ApiAccountAccess()
export class CompanionController {
  private readonly sleepImportEnabled: boolean;
  private readonly commands: CommandBus;
  private readonly queries: QueryBus;
  constructor(
    @Inject(CommandBus) commands: CommandBus,
    @Inject(QueryBus) queries: QueryBus,
    @Inject(LOCAL_APPLE_HEALTH_IMPORTS)
    sleepImportEnabled: boolean
  ) {
    this.sleepImportEnabled = sleepImportEnabled;
    this.commands = commands;
    this.queries = queries;
  }
  @Get("apple-health/sleep/:timeZone")
  @ApiContractOperation({ operationId: "getAppleHealthSleep" })
  @ApiParam({ name: "timeZone", schema: { type: "string" } })
  @ApiOkResponse({
    description: "Latest imported sleep",
    schema: apiSchemaRef("AppleHealthSleepView"),
  })
  @SerializeOptions({ schema: appleHealthSleepViewSchema })
  sleep(@Req() request: AccountRequest, @Param("timeZone") timeZone: string) {
    if (!this.sleepImportEnabled) {
      return { state: "unavailable" };
    }

    return this.queries.execute(
      new GetAppleHealthSleepQuery(
        accountOwner(request),
        appleHealthTimeZoneSchema.parse(timeZone)
      )
    );
  }

  @Post("apple-health/sleep")
  @ApiContractOperation({ operationId: "importAppleHealthSleep" })
  @ApiBody({ required: true, schema: apiSchemaRef("AppleHealthSleepImport") })
  @ApiCreatedResponse({
    description: "Committed sleep import",
    schema: apiSchemaRef("AppleHealthSleepView"),
  })
  @ApiErrorResponses(404, 409, 413)
  @SerializeOptions({ schema: appleHealthSleepViewSchema })
  async importSleep(@Req() request: AccountRequest) {
    if (!this.sleepImportEnabled) {
      throw new NotFoundException();
    }

    const input = await readBoundedJson(
      request,
      512 * 1024,
      appleHealthSleepImportSchema
    );

    return this.commands.execute(
      new ImportAppleHealthSleepCommand(accountOwner(request), input)
    );
  }

  @Get("settings")
  @ApiContractOperation({ operationId: "getCompanionSettings" })
  @ApiOkResponse({
    description: "Current companion settings",
    schema: apiSchemaRef("CompanionSettings"),
  })
  @SerializeOptions({ schema: companionSettingsSchema })
  settings(@Req() request: AccountRequest) {
    return this.queries.execute(
      new GetCompanionSettingsQuery(accountOwner(request))
    );
  }
  @Get("days/:date")
  @ApiContractOperation({ operationId: "getCompanionDay" })
  @ApiParam({ name: "date", schema: { format: "date", type: "string" } })
  @ApiOkResponse({
    description: "Current policy-checked day",
    schema: apiSchemaRef("CompanionDayView"),
  })
  @SerializeOptions({ schema: companionDayViewSchema })
  day(
    @Req() request: AccountRequest,
    @Param({ schema: companionDayParamsSchema }) params: CompanionDayParams
  ) {
    return this.queries.execute(
      new GetCompanionDayQuery(accountOwner(request), params.date)
    );
  }
  @Get("commands/:commandId")
  @ApiContractOperation({ operationId: "getCompanionCommand" })
  @ApiParam({ name: "commandId", schema: { format: "uuid", type: "string" } })
  @ApiOkResponse({
    description: "Command receipt and current companion state",
    schema: apiSchemaRef("CompanionCommandResult"),
  })
  @ApiErrorResponses(404)
  @SerializeOptions({ schema: companionCommandResultSchema })
  result(
    @Req() request: AccountRequest,
    @Param({ schema: companionCommandParamsSchema })
    params: CompanionCommandParams
  ) {
    return this.queries.execute(
      new GetCompanionCommandQuery(accountOwner(request), params.commandId)
    );
  }
  @Post("commands")
  @ApiContractOperation({ operationId: "applyCompanionCommand" })
  @ApiBody({ required: true, schema: apiSchemaRef("CompanionCommand") })
  @ApiCreatedResponse({
    description: "Committed command and current companion state",
    schema: apiSchemaRef("CompanionCommandResult"),
  })
  @ApiErrorResponses(404, 409, 413)
  @SerializeOptions({ schema: companionCommandResultSchema })
  async submit(@Req() request: AccountRequest) {
    const command = await readCompanionCommand(request);

    return this.commands.execute(
      new ApplyCompanionCommand(accountOwner(request), command)
    );
  }
}
