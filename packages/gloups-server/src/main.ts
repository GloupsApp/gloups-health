import { BunRuntime } from '@effect/platform-bun';
import { Cause, Effect, Layer } from 'effect';
import { apiLayer } from './app';
import { ConfigService } from './config';

BunRuntime.runMain(
  Effect.suspend(() => Layer.launch(apiLayer(new ConfigService()))).pipe(
    Effect.tapCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.void
        : Effect.logError('API startup failed. Check DATABASE_URL, JWT_SECRET, and PORT.'),
    ),
  ),
  { disableErrorReporting: true },
);
