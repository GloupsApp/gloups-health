import { BunRuntime } from "@effect/platform-bun";
import { Cause, Config, Effect, Layer } from "effect";

import { DatabaseUrlError } from "../persistence/Layers/PostgresLive";
import { serverLayer } from "./app";

BunRuntime.runMain(
  Layer.launch(serverLayer()).pipe(
    Effect.tapCause((cause) => {
      if (Cause.hasInterruptsOnly(cause)) {
        return Effect.void;
      }

      const error = Cause.squash(cause);

      if (
        error instanceof Config.ConfigError ||
        error instanceof DatabaseUrlError
      ) {
        return Effect.logError("Invalid v2 configuration", error.message);
      }

      return Effect.logError(
        "Server v2 startup failed. Check the database, migrations, and listen address."
      );
    })
  ),
  { disableErrorReporting: true }
);
