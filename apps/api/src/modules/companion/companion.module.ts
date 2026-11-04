import { AccountsModule } from "@accounts/accounts.module";
import { API_CONFIG, ApiConfigModule } from "@api/api-config.module";
import type { ApiConfig } from "@api/config";
import { ApplyCompanionHandler } from "@companion/application/commands/apply-companion.handler";
import { ChangeAppleHealthHandler } from "@companion/application/commands/change-apple-health.handler";
import { ChangeConversationHandler } from "@companion/application/commands/change-conversation.handler";
import { ChangeSharingHandler } from "@companion/application/commands/change-sharing.handler";
import { GenerateBriefHandler } from "@companion/application/commands/generate-brief.handler";
import { BriefProvider } from "@companion/application/ports/brief-provider.port";
import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { CompanionWriter } from "@companion/application/ports/companion-writer.port";
import { GetAppleHealthConnectionHandler } from "@companion/application/queries/get-apple-health-connection.handler";
import { GetAppleHealthMovementHandler } from "@companion/application/queries/get-apple-health-movement.handler";
import { GetAppleHealthSleepHandler } from "@companion/application/queries/get-apple-health-sleep.handler";
import { GetAppleHealthStatusHandler } from "@companion/application/queries/get-apple-health-status.handler";
import { GetBriefHandler } from "@companion/application/queries/get-brief.handler";
import { GetCompanionCommandHandler } from "@companion/application/queries/get-companion-command.handler";
import { GetCompanionDayHandler } from "@companion/application/queries/get-companion-day.handler";
import { GetCompanionSettingsHandler } from "@companion/application/queries/get-companion-settings.handler";
import { GetConversationHandler } from "@companion/application/queries/get-conversation.handler";
import { GetDailyContextHandler } from "@companion/application/queries/get-daily-context.handler";
import { GetDailyHistoryHandler } from "@companion/application/queries/get-daily-history.handler";
import { GetInferenceContextHandler } from "@companion/application/queries/get-inference-context.handler";
import { GetMealDayHandler } from "@companion/application/queries/get-meal-day.handler";
import { GetSharingHandler } from "@companion/application/queries/get-sharing.handler";
import { INFERENCE_LIMITS } from "@companion/application/run-inference-provider";
import {
  AppleHealthController,
  LOCAL_APPLE_HEALTH_IMPORTS,
} from "@companion/http/apple-health.controller";
import { CompanionInferenceController } from "@companion/http/companion-inference.controller";
import {
  CompanionSharingController,
  LOCAL_SYNTHETIC_COMPANION,
} from "@companion/http/companion-sharing.controller";
import { CompanionController } from "@companion/http/companion.controller";
import { SyntheticBriefProvider } from "@companion/integrations/synthetic-brief.provider";
import { DrizzleCompanionRepository } from "@companion/persistence/drizzle-companion.repository";
import { Module, StandardSchemaValidationPipe } from "@nestjs/common";
import { ObservabilityModule } from "@observability/public";

@Module({
  controllers: [
    CompanionController,
    AppleHealthController,
    CompanionSharingController,
    CompanionInferenceController,
  ],
  exports: [],
  imports: [AccountsModule, ApiConfigModule, ObservabilityModule],
  providers: [
    StandardSchemaValidationPipe,
    {
      inject: [API_CONFIG],
      provide: LOCAL_APPLE_HEALTH_IMPORTS,
      useFactory: (config: ApiConfig) =>
        config.NODE_ENV !== "production" && config.LOCAL_APPLE_HEALTH_IMPORTS,
    },
    {
      inject: [API_CONFIG],
      provide: LOCAL_SYNTHETIC_COMPANION,
      useFactory: (config: ApiConfig) =>
        config.NODE_ENV === "test" && config.LOCAL_SYNTHETIC_COMPANION,
    },
    DrizzleCompanionRepository,
    SyntheticBriefProvider,
    { provide: BriefProvider, useExisting: SyntheticBriefProvider },
    {
      inject: [API_CONFIG, LOCAL_SYNTHETIC_COMPANION],
      provide: INFERENCE_LIMITS,
      useFactory: (config: ApiConfig, enabled: boolean) => ({
        enabled,
        globalUnits: config.SYNTHETIC_INFERENCE_GLOBAL_UNITS,
        perAccount: config.SYNTHETIC_INFERENCE_ACCOUNT_LIMIT,
      }),
    },
    { provide: CompanionReader, useExisting: DrizzleCompanionRepository },
    { provide: CompanionWriter, useExisting: DrizzleCompanionRepository },
    ApplyCompanionHandler,
    ChangeAppleHealthHandler,
    ChangeConversationHandler,
    ChangeSharingHandler,
    GenerateBriefHandler,
    GetBriefHandler,
    GetAppleHealthConnectionHandler,
    GetAppleHealthMovementHandler,
    GetAppleHealthSleepHandler,
    GetAppleHealthStatusHandler,
    GetCompanionSettingsHandler,
    GetCompanionDayHandler,
    GetCompanionCommandHandler,
    GetConversationHandler,
    GetDailyContextHandler,
    GetDailyHistoryHandler,
    GetInferenceContextHandler,
    GetMealDayHandler,
    GetSharingHandler,
  ],
})
export class CompanionModule {}
