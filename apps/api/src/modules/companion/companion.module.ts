import { AccountsModule } from "@accounts/accounts.module";
import { API_CONFIG, ApiConfigModule } from "@api/api-config.module";
import type { ApiConfig } from "@api/config";
import { ApplyCompanionHandler } from "@companion/application/commands/apply-companion.handler";
import { ChangeAppleHealthHandler } from "@companion/application/commands/change-apple-health.handler";
import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { CompanionWriter } from "@companion/application/ports/companion-writer.port";
import { GetAppleHealthConnectionHandler } from "@companion/application/queries/get-apple-health-connection.handler";
import { GetAppleHealthMovementHandler } from "@companion/application/queries/get-apple-health-movement.handler";
import { GetAppleHealthSleepHandler } from "@companion/application/queries/get-apple-health-sleep.handler";
import { GetAppleHealthStatusHandler } from "@companion/application/queries/get-apple-health-status.handler";
import { GetCompanionCommandHandler } from "@companion/application/queries/get-companion-command.handler";
import { GetCompanionDayHandler } from "@companion/application/queries/get-companion-day.handler";
import { GetCompanionSettingsHandler } from "@companion/application/queries/get-companion-settings.handler";
import { GetDailyContextHandler } from "@companion/application/queries/get-daily-context.handler";
import { GetDailyHistoryHandler } from "@companion/application/queries/get-daily-history.handler";
import { GetMealDayHandler } from "@companion/application/queries/get-meal-day.handler";
import {
  AppleHealthController,
  LOCAL_APPLE_HEALTH_IMPORTS,
} from "@companion/http/apple-health.controller";
import { CompanionController } from "@companion/http/companion.controller";
import { DrizzleCompanionRepository } from "@companion/persistence/drizzle-companion.repository";
import { Module, StandardSchemaValidationPipe } from "@nestjs/common";

@Module({
  controllers: [CompanionController, AppleHealthController],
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
    ChangeAppleHealthHandler,
    GetAppleHealthConnectionHandler,
    GetAppleHealthMovementHandler,
    GetAppleHealthSleepHandler,
    GetAppleHealthStatusHandler,
    GetCompanionSettingsHandler,
    GetCompanionDayHandler,
    GetCompanionCommandHandler,
    GetDailyContextHandler,
    GetDailyHistoryHandler,
    GetMealDayHandler,
  ],
})
export class CompanionModule {}
