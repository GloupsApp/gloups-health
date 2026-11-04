import { AccountAdmissionGuard, accountOwner } from "@accounts/public";
import type { AccountRequest } from "@accounts/public";
import {
  ApiAccountAccess,
  ApiContractOperation,
  ApiErrorResponses,
  apiSchemaRef,
} from "@api/openapi";
import { ChangeAppleHealthCommand } from "@companion/application/commands/change-apple-health.command";
import { GetAppleHealthConnectionQuery } from "@companion/application/queries/get-apple-health-connection.query";
import { GetAppleHealthMovementQuery } from "@companion/application/queries/get-apple-health-movement.query";
import { GetAppleHealthSleepQuery } from "@companion/application/queries/get-apple-health-sleep.query";
import { GetAppleHealthStatusQuery } from "@companion/application/queries/get-apple-health-status.query";
import { readAppleHealthBatch } from "@companion/http/apple-health-json";
import { readBoundedJson } from "@companion/http/companion-json";
import {
  appleHealthConnectionChangeSchema,
  appleHealthConnectionViewSchema,
  appleHealthDaySchema,
  appleHealthMovementViewSchema,
  appleHealthSleepViewSchema,
  appleHealthStatusViewSchema,
  appleHealthTimeZoneSchema,
} from "@gloups/shared/contracts";
import type { AppleHealthDay } from "@gloups/shared/contracts";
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
export class AppleHealthController {
  private readonly appleHealthImportsEnabled: boolean;
  private readonly commands: CommandBus;
  private readonly queries: QueryBus;
  constructor(
    @Inject(CommandBus) commands: CommandBus,
    @Inject(QueryBus) queries: QueryBus,
    @Inject(LOCAL_APPLE_HEALTH_IMPORTS)
    appleHealthImportsEnabled: boolean
  ) {
    this.appleHealthImportsEnabled = appleHealthImportsEnabled;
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
    if (!this.appleHealthImportsEnabled) {
      return { state: "unavailable" };
    }

    return this.queries.execute(
      new GetAppleHealthSleepQuery(
        accountOwner(request),
        appleHealthTimeZoneSchema.parse(timeZone)
      )
    );
  }

  @Get("apple-health/movement/:date/:timeZone")
  @ApiContractOperation({ operationId: "getAppleHealthMovement" })
  @ApiParam({ name: "date", schema: { format: "date", type: "string" } })
  @ApiParam({ name: "timeZone", schema: { type: "string" } })
  @ApiOkResponse({
    description: "Movement for the selected day",
    schema: apiSchemaRef("AppleHealthMovementView"),
  })
  @SerializeOptions({ schema: appleHealthMovementViewSchema })
  movement(
    @Req() request: AccountRequest,
    @Param({ schema: appleHealthDaySchema }) day: AppleHealthDay
  ) {
    if (!this.appleHealthImportsEnabled) {
      return { state: "unavailable" };
    }

    return this.queries.execute(
      new GetAppleHealthMovementQuery(accountOwner(request), day)
    );
  }

  @Get("apple-health/connection")
  @ApiContractOperation({ operationId: "getAppleHealthConnection" })
  @ApiOkResponse({
    description: "Apple Health connection and cursors",
    schema: apiSchemaRef("AppleHealthConnectionView"),
  })
  @SerializeOptions({ schema: appleHealthConnectionViewSchema })
  healthConnection(@Req() request: AccountRequest) {
    if (!this.appleHealthImportsEnabled) {
      return { state: "unavailable" };
    }

    return this.queries.execute(
      new GetAppleHealthConnectionQuery(accountOwner(request))
    );
  }

  @Get("apple-health/status")
  @ApiContractOperation({ operationId: "getAppleHealthStatus" })
  @ApiOkResponse({
    description: "Apple Health connection and most recent record import",
    schema: apiSchemaRef("AppleHealthStatusView"),
  })
  @SerializeOptions({ schema: appleHealthStatusViewSchema })
  status(@Req() request: AccountRequest) {
    if (!this.appleHealthImportsEnabled) {
      return { state: "unavailable" };
    }

    return this.queries.execute(
      new GetAppleHealthStatusQuery(accountOwner(request))
    );
  }

  @Post("apple-health/connection")
  @ApiContractOperation({ operationId: "changeAppleHealthConnection" })
  @ApiBody({
    required: true,
    schema: apiSchemaRef("AppleHealthConnectionChange"),
  })
  @ApiCreatedResponse({
    description: "Committed connection state",
    schema: apiSchemaRef("AppleHealthConnectionView"),
  })
  @ApiErrorResponses(404, 409, 413)
  @SerializeOptions({ schema: appleHealthConnectionViewSchema })
  async changeHealthConnection(@Req() request: AccountRequest) {
    if (!this.appleHealthImportsEnabled) {
      throw new NotFoundException();
    }

    const input = await readBoundedJson(
      request,
      4096,
      appleHealthConnectionChangeSchema
    );

    return this.commands.execute(
      new ChangeAppleHealthCommand(accountOwner(request), {
        input,
        kind: "connection",
      })
    );
  }

  @Post("apple-health/sync")
  @ApiContractOperation({ operationId: "syncAppleHealth" })
  @ApiBody({ required: true, schema: apiSchemaRef("AppleHealthBatch") })
  @ApiCreatedResponse({
    description: "Applied records and committed cursor",
    schema: apiSchemaRef("AppleHealthConnectionView"),
  })
  @ApiErrorResponses(404, 409, 413)
  @SerializeOptions({ schema: appleHealthConnectionViewSchema })
  async syncHealth(@Req() request: AccountRequest) {
    if (!this.appleHealthImportsEnabled) {
      throw new NotFoundException();
    }

    const input = await readAppleHealthBatch(request);

    return this.commands.execute(
      new ChangeAppleHealthCommand(accountOwner(request), {
        input,
        kind: "sync",
      })
    );
  }
}
