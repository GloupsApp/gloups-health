import { BunRuntime } from "@effect/platform-bun";
import { Cause, Config, Effect, Layer } from "effect";

import { ServerLive } from "./app";

BunRuntime.runMain(
  Layer.launch(ServerLive).pipe(
    Effect.tapCause((cause) => {
      if (Cause.hasInterruptsOnly(cause)) {
        return Effect.void;
      }

      const error = Cause.squash(cause);

      if (error instanceof Config.ConfigError) {
        return Effect.logError(
          "Invalid v2 configuration. Check the environment settings."
        );
      }

      return Effect.logError(
        "Server v2 startup failed. Check the database, migrations, and listen address."
      );
    })
  ),
  { disableErrorReporting: true }
);
