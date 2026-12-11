import { BunRuntime } from '@effect/platform-bun';
import { Cause, Config, Effect, Layer, Schema } from 'effect';
import { apiLayer } from './app';
import { DatabaseUrlError } from './db/database';

const api = apiLayer().pipe(
  Layer.launch,
  Effect.tapCause((cause) => {
    if (Cause.hasInterruptsOnly(cause)) return Effect.void;
    const error = Cause.squash(cause);
    if (error instanceof Config.ConfigError || Schema.is(DatabaseUrlError)(error)) {
      return Effect.logError('Invalid API configuration', error.message);
    }
    return Effect.logError('API startup failed. Check the database connection and listen address.');
  }),
);

BunRuntime.runMain(api, { disableErrorReporting: true });
