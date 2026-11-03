import { API_CONFIG, ApiConfigModule } from "@api/api-config.module";
import type { ApiConfig } from "@api/config";
import { DatabaseModule } from "@database/database.module";
import { Module } from "@nestjs/common";
import { ApiLogger } from "@observability/api-logger";
import { ApiMetrics } from "@observability/api-metrics";
import { MobileTelemetry } from "@observability/mobile-telemetry";
import { MobileTelemetryHttp } from "@observability/mobile-telemetry-http";
import { MobileTelemetryController } from "@observability/mobile-telemetry.controller";
import { OperationalTelemetry } from "@observability/operational-telemetry.port";
import { PostHogTelemetry } from "@observability/posthog-telemetry";
import { RuntimeTelemetry } from "@observability/runtime-telemetry";

@Module({
  controllers: [MobileTelemetryController],
  exports: [ApiLogger, OperationalTelemetry],
  imports: [ApiConfigModule, DatabaseModule],
  providers: [
    ApiLogger,
    ApiMetrics,
    PostHogTelemetry,
    RuntimeTelemetry,
    { provide: OperationalTelemetry, useExisting: RuntimeTelemetry },
    {
      inject: [OperationalTelemetry],
      provide: MobileTelemetry,
      useFactory: (telemetry: OperationalTelemetry) =>
        new MobileTelemetry((events) => telemetry.recordMobile(events)),
    },
    {
      inject: [API_CONFIG, MobileTelemetry],
      provide: MobileTelemetryHttp,
      useFactory: (config: ApiConfig, telemetry: MobileTelemetry) =>
        new MobileTelemetryHttp(config, telemetry),
    },
  ],
})
export class ObservabilityModule {}
