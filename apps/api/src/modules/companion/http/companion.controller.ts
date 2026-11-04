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
import { ApplyCompanionCommand } from "@companion/application/commands/apply-companion.command";
import { GetCompanionCommandQuery } from "@companion/application/queries/get-companion-command.query";
import { GetCompanionDayQuery } from "@companion/application/queries/get-companion-day.query";
import { GetCompanionSettingsQuery } from "@companion/application/queries/get-companion-settings.query";
import { GetDailyContextQuery } from "@companion/application/queries/get-daily-context.query";
import { GetDailyHistoryQuery } from "@companion/application/queries/get-daily-history.query";
import { GetMealDayQuery } from "@companion/application/queries/get-meal-day.query";
import { LOCAL_APPLE_HEALTH_IMPORTS } from "@companion/http/apple-health.controller";
import { readCompanionCommand } from "@companion/http/companion-json";
import {
  appleHealthDaySchema,
  companionCommandParamsSchema,
  companionCommandResultSchema,
  companionDayParamsSchema,
  companionDayViewSchema,
  companionSettingsSchema,
  dailyContextSchema,
  dailyHistoryParamsSchema,
  dailyHistorySchema,
  mealDayViewSchema,
} from "@gloups/contracts";
import type {
  AppleHealthDay,
  CompanionCommandParams,
  CompanionDayParams,
  DailyHistoryParams,
} from "@gloups/contracts";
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

@Controller("api/companion")
@UseGuards(AccountAdmissionGuard)
@ApiAccountAccess()
export class CompanionController {
  private readonly commands: CommandBus;
  private readonly queries: QueryBus;
  private readonly appleHealthEnabled: boolean;
  constructor(
    @Inject(CommandBus) commands: CommandBus,
    @Inject(QueryBus) queries: QueryBus,
    @Inject(LOCAL_APPLE_HEALTH_IMPORTS) appleHealthEnabled: boolean
  ) {
    this.commands = commands;
    this.queries = queries;
    this.appleHealthEnabled = appleHealthEnabled;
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
  @Get("days/:date/context/:timeZone")
  @ExistingAccountOnly()
  @ApiContractOperation({ operationId: "getDailyContext" })
  @ApiParam({ name: "date", schema: { format: "date", type: "string" } })
  @ApiParam({ name: "timeZone", schema: { type: "string" } })
  @ApiOkResponse({
    description: "Policy-checked daily facts and source records",
    schema: apiSchemaRef("DailyContext"),
  })
  @ApiErrorResponses(404)
  @SerializeOptions({ schema: dailyContextSchema })
  context(
    @Req() request: AccountRequest,
    @Param({ schema: appleHealthDaySchema }) selection: AppleHealthDay
  ) {
    return this.queries.execute(
      new GetDailyContextQuery(
        accountOwner(request),
        selection,
        this.appleHealthEnabled
      )
    );
  }

  @Get("history/:date/:timeZone/:period")
  @ExistingAccountOnly()
  @ApiContractOperation({ operationId: "getDailyHistory" })
  @ApiParam({ name: "date", schema: { format: "date", type: "string" } })
  @ApiParam({ name: "timeZone", schema: { type: "string" } })
  @ApiParam({ name: "period", schema: { enum: ["7", "14"], type: "string" } })
  @ApiOkResponse({
    description: "Policy-checked recent daily observations, newest first",
    schema: apiSchemaRef("DailyHistory"),
  })
  @ApiErrorResponses(404)
  @SerializeOptions({ schema: dailyHistorySchema })
  history(
    @Req() request: AccountRequest,
    @Param({ schema: dailyHistoryParamsSchema }) {
      date,
      period,
      timeZone,
    }: DailyHistoryParams
  ) {
    return this.queries.execute(
      new GetDailyHistoryQuery(
        accountOwner(request),
        { date, period: period === "7" ? 7 : 14, timeZone },
        this.appleHealthEnabled
      )
    );
  }

  @Get("days/:date/meals")
  @ApiContractOperation({ operationId: "getMealDay" })
  @ApiParam({ name: "date", schema: { format: "date", type: "string" } })
  @ApiOkResponse({
    description: "Current policy-checked meal diary for the date",
    schema: apiSchemaRef("MealDayView"),
  })
  @SerializeOptions({ schema: mealDayViewSchema })
  meals(
    @Req() request: AccountRequest,
    @Param({ schema: companionDayParamsSchema }) params: CompanionDayParams
  ) {
    return this.queries.execute(
      new GetMealDayQuery(accountOwner(request), params.date)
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
