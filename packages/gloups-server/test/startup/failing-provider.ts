import { writeSync } from "node:fs";

import { ApiConfigModule } from "@api/api-config.module";
import { Logger } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";

export const AppModule = {
  ...ApiConfigModule,
  providers: [
    ...(ApiConfigModule.providers ?? []),
    {
      provide: "FAILING_PROVIDER",
      useFactory: () => {
        writeSync(3, "provider invoked");
        Logger.warn("synthetic-private-startup-warning");
        throw new Error("synthetic-private-provider-failure");
      },
    },
  ],
} satisfies DynamicModule;
