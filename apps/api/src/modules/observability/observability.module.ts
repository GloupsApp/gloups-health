import { ApiConfigModule } from "@api/api-config.module";
import { ApiConfig } from "@api/config";
import { DATABASE_READY } from "@database/database-readiness.port";
import { DatabaseModule } from "@database/database.module";
import { Module } from "@nestjs/common";
import { ApiMetrics } from "@observability/api-metrics";
import { DatabasePoolStatsReader } from "@observability/database-pool-stats";
import { HTTP_METRICS } from "@observability/http-metrics.port";
import type { ObserveHttpRequest } from "@observability/http-metrics.port";
import { MobileTelemetry } from "@observability/mobile-telemetry";
import { MobileTelemetryHttp } from "@observability/mobile-telemetry-http";
import { MobileTelemetryController } from "@observability/mobile-telemetry.controller";
import { OperationalTelemetry } from "@observability/operational-telemetry.port";
import { RuntimeTelemetry } from "@observability/runtime-telemetry";

@Module({
  controllers: [MobileTelemetryController],
  exports: [OperationalTelemetry],
  imports: [ApiConfigModule, DatabaseModule],
  providers: [
    {
      inject: [ApiConfig, ApiMetrics],
      provide: RuntimeTelemetry,
      useFactory: (config: ApiConfig, metrics: ApiMetrics) =>
        new RuntimeTelemetry(config, metrics),
    },
    { provide: OperationalTelemetry, useExisting: RuntimeTelemetry },
    {
      inject: [OperationalTelemetry],
      provide: MobileTelemetry,
      useFactory: (telemetry: OperationalTelemetry) =>
        new MobileTelemetry((events) => telemetry.recordMobile(events)),
    },
    {
      inject: [ApiConfig, MobileTelemetry],
      provide: MobileTelemetryHttp,
      useFactory: (config: ApiConfig, telemetry: MobileTelemetry) =>
        new MobileTelemetryHttp(config, telemetry),
    },
    {
      inject: [RuntimeTelemetry],
      provide: HTTP_METRICS,
      useFactory:
        (telemetry: RuntimeTelemetry): ObserveHttpRequest =>
        (request, response, next) =>
          telemetry.observe(request, response, next),
    },
    {
      inject: [ApiConfig, DATABASE_READY, DatabasePoolStatsReader],
      provide: ApiMetrics,
      useFactory: (
        config: ApiConfig,
        ready: () => Promise<void>,
        pool: DatabasePoolStatsReader
      ) => new ApiMetrics(config, ready, () => pool.read()),
    },
    DatabasePoolStatsReader,
  ],
})
export class ObservabilityModule {}
