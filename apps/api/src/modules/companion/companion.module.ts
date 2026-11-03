import { AccountsModule } from "@accounts/accounts.module";
import { ApplyCompanionHandler } from "@companion/application/commands/apply-companion.handler";
import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { CompanionWriter } from "@companion/application/ports/companion-writer.port";
import { GetCompanionCommandHandler } from "@companion/application/queries/get-companion-command.handler";
import { GetCompanionDayHandler } from "@companion/application/queries/get-companion-day.handler";
import { GetCompanionSettingsHandler } from "@companion/application/queries/get-companion-settings.handler";
import { CompanionController } from "@companion/http/companion.controller";
import { DrizzleCompanionRepository } from "@companion/persistence/drizzle-companion.repository";
import { Module, StandardSchemaValidationPipe } from "@nestjs/common";

@Module({
  controllers: [CompanionController],
  exports: [],
  imports: [AccountsModule],
  providers: [
    StandardSchemaValidationPipe,
    DrizzleCompanionRepository,
    { provide: CompanionReader, useExisting: DrizzleCompanionRepository },
    { provide: CompanionWriter, useExisting: DrizzleCompanionRepository },
    ApplyCompanionHandler,
    GetCompanionSettingsHandler,
    GetCompanionDayHandler,
    GetCompanionCommandHandler,
  ],
})
export class CompanionModule {}
