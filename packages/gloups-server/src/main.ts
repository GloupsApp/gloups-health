import { BunRuntime } from '@effect/platform-bun';
import { Cause, Config, Effect, Layer } from 'effect';
import { apiLayer } from './app';
import { DatabaseUrlError } from './db/database';

BunRuntime.runMain(
  Layer.launch(apiLayer()).pipe(
    Effect.tapCause((cause) => {
      if (Cause.hasInterruptsOnly(cause)) return Effect.void;
      const error = Cause.squash(cause);
      if (error instanceof Config.ConfigError || error instanceof DatabaseUrlError) {
        return Effect.logError('Invalid API configuration', error.message);
      }
      return Effect.logError('API startup failed. Check the database connection and listen address.');
    }),
  ),
  { disableErrorReporting: true },
);
