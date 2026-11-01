import { ApiConfigModule } from "@api/api-config.module";
import { ApiConfig } from "@api/config";
import {
  DATABASE_POOL_STATS,
  DATABASE_READY,
} from "@database/database-readiness.port";
import { DrizzleReadiness } from "@database/drizzle-readiness";
import { IDENTITY_DATABASE } from "@database/public";
import * as schema from "@database/schema";
import { Module } from "@nestjs/common";
import { DrizzleModule } from "@nestjs/drizzle";
import { drizzle } from "drizzle-orm/node-postgres";

@Module({
  exports: [DATABASE_POOL_STATS, DATABASE_READY],
  imports: [
    DrizzleModule.forRootAsync({
      imports: [ApiConfigModule],
      inject: [ApiConfig],
      name: IDENTITY_DATABASE,
      useFactory: (config: ApiConfig) => ({
        autoCloseConnection: true,
        connection: {
          connectionString: config.DATABASE_URL,
          connectionTimeoutMillis: 2000,
          max: 10,
          query_timeout: 4000,
          statement_timeout: 3000,
        },
        drizzle,
        schema,
      }),
    }),
  ],
  providers: [
    {
      inject: [DrizzleReadiness],
      provide: DATABASE_POOL_STATS,
      useFactory: (readiness: DrizzleReadiness) => () => readiness.poolStats(),
    },
    {
      inject: [DrizzleReadiness],
      provide: DATABASE_READY,
      useFactory: (readiness: DrizzleReadiness) => () => readiness.ready(),
    },
    DrizzleReadiness,
  ],
})
export class DatabaseModule {}
