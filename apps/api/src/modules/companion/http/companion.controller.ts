import { AccountAdmissionGuard, accountOwner } from "@accounts/public";
import type { AccountRequest } from "@accounts/public";
import { ApplyCompanionCommand } from "@companion/application/commands/apply-companion.command";
import { GetCompanionCommandQuery } from "@companion/application/queries/get-companion-command.query";
import { GetCompanionDayQuery } from "@companion/application/queries/get-companion-day.query";
import { GetCompanionSettingsQuery } from "@companion/application/queries/get-companion-settings.query";
import { readCompanionCommand } from "@companion/http/companion-json";
import {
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
  Param,
  Post,
  Req,
  SerializeOptions,
  UseGuards,
} from "@nestjs/common";
import { CommandBus, QueryBus } from "@nestjs/cqrs";

@Controller("api/companion")
@UseGuards(AccountAdmissionGuard)
export class CompanionController {
  private readonly commands: CommandBus;
  private readonly queries: QueryBus;
  constructor(
    @Inject(CommandBus) commands: CommandBus,
    @Inject(QueryBus) queries: QueryBus
  ) {
    this.commands = commands;
    this.queries = queries;
  }
  @Get("settings")
  @SerializeOptions({ schema: companionSettingsSchema })
  settings(@Req() request: AccountRequest) {
    return this.queries.execute(
      new GetCompanionSettingsQuery(accountOwner(request))
    );
  }
  @Get("days/:date")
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
  @SerializeOptions({ schema: companionCommandResultSchema })
  async submit(@Req() request: AccountRequest) {
    const command = await readCompanionCommand(request);

    return this.commands.execute(
      new ApplyCompanionCommand(accountOwner(request), command)
    );
  }
}
