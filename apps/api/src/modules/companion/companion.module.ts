import { AccountsModule } from "@accounts/accounts.module";
import { API_CONFIG, ApiConfigModule } from "@api/api-config.module";
import type { ApiConfig } from "@api/config";
import { ApplyCompanionHandler } from "@companion/application/commands/apply-companion.handler";
import { ImportAppleHealthMovementHandler } from "@companion/application/commands/import-apple-health-movement.handler";
import { ImportAppleHealthSleepHandler } from "@companion/application/commands/import-apple-health-sleep.handler";
import { ImportAppleHealthWorkoutsHandler } from "@companion/application/commands/import-apple-health-workouts.handler";
import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { CompanionWriter } from "@companion/application/ports/companion-writer.port";
import { GetAppleHealthMovementHandler } from "@companion/application/queries/get-apple-health-movement.handler";
import { GetAppleHealthSleepHandler } from "@companion/application/queries/get-apple-health-sleep.handler";
import { GetCompanionCommandHandler } from "@companion/application/queries/get-companion-command.handler";
import { GetCompanionDayHandler } from "@companion/application/queries/get-companion-day.handler";
import { GetCompanionSettingsHandler } from "@companion/application/queries/get-companion-settings.handler";
import {
  CompanionController,
  LOCAL_APPLE_HEALTH_IMPORTS,
} from "@companion/http/companion.controller";
import { DrizzleCompanionRepository } from "@companion/persistence/drizzle-companion.repository";
import { Module, StandardSchemaValidationPipe } from "@nestjs/common";

@Module({
  controllers: [CompanionController],
  exports: [],
  imports: [AccountsModule, ApiConfigModule],
  providers: [
    StandardSchemaValidationPipe,
    {
      inject: [API_CONFIG],
      provide: LOCAL_APPLE_HEALTH_IMPORTS,
      useFactory: (config: ApiConfig) =>
        config.NODE_ENV !== "production" && config.LOCAL_APPLE_HEALTH_IMPORTS,
    },
    DrizzleCompanionRepository,
    { provide: CompanionReader, useExisting: DrizzleCompanionRepository },
    { provide: CompanionWriter, useExisting: DrizzleCompanionRepository },
    ApplyCompanionHandler,
    ImportAppleHealthMovementHandler,
    ImportAppleHealthSleepHandler,
    ImportAppleHealthWorkoutsHandler,
    GetAppleHealthMovementHandler,
    GetAppleHealthSleepHandler,
    GetCompanionSettingsHandler,
    GetCompanionDayHandler,
    GetCompanionCommandHandler,
  ],
})
export class CompanionModule {}
