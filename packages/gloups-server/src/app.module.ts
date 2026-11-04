import { ApiConfigModule } from "@api/api-config.module";
import { HealthController } from "@api/health.controller";
import { httpErrors } from "@api/http-errors.filter";
import { CompanionModule } from "@companion/companion.module";
import { DatabaseModule } from "@database/database.module";
import { IamModule } from "@iam/public";
import {
  Module,
  StandardSchemaSerializerInterceptor,
  StandardSchemaValidationPipe,
} from "@nestjs/common";
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { CqrsModule } from "@nestjs/cqrs";
import {
  ObservabilityModule,
  OperationalTelemetry,
} from "@observability/public";

@Module({
  controllers: [HealthController],
  imports: [
    ApiConfigModule,
    CqrsModule.forRoot(),
    DatabaseModule,
    IamModule,
    CompanionModule,
    ObservabilityModule,
  ],
  providers: [
    {
      inject: [OperationalTelemetry],
      provide: APP_FILTER,
      useFactory: httpErrors,
    },
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    {
      provide: APP_INTERCEPTOR,
      useClass: StandardSchemaSerializerInterceptor,
    },
  ],
})
export class AppModule {}
