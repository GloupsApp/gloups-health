import { ApiConfigModule } from "@api/api-config.module";
import { DatabaseModule } from "@database/database.module";
import { Inject, Module, RequestMethod } from "@nestjs/common";
import type { MiddlewareConsumer, NestModule } from "@nestjs/common";
import { ApiMetrics } from "@observability/api-metrics";

@Module({
  imports: [ApiConfigModule, DatabaseModule],
  providers: [ApiMetrics],
})
export class ObservabilityModule implements NestModule {
  private readonly metrics: ApiMetrics;

  constructor(@Inject(ApiMetrics) metrics: ApiMetrics) {
    this.metrics = metrics;
  }

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(this.metrics.observe.bind(this.metrics)).forRoutes({
      method: RequestMethod.ALL,
      path: "{*path}",
    });
  }
}
