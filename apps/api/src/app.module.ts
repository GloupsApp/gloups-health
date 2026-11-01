import { ApiConfigModule } from "@api/api-config.module";
import { HealthController } from "@api/health.controller";
import { HttpErrors } from "@api/http-errors.filter";
import { DatabaseModule } from "@database/database.module";
import { IamModule } from "@iam/public";
import {
  Module,
  StandardSchemaSerializerInterceptor,
  StandardSchemaValidationPipe,
} from "@nestjs/common";
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { CqrsModule } from "@nestjs/cqrs";
import { ObservabilityModule } from "@observability/public";

@Module({
  controllers: [HealthController],
  imports: [
    ApiConfigModule,
    CqrsModule.forRoot(),
    DatabaseModule,
    IamModule,
    ObservabilityModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: HttpErrors },
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    {
      provide: APP_INTERCEPTOR,
      useClass: StandardSchemaSerializerInterceptor,
    },
  ],
})
export class AppModule {}
