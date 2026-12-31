import * as Cloudflare from '@alchemy.run/cloudflare';
import { Effect, Option, Redacted } from 'effect';
import { HttpServerResponse } from 'effect/http';
import { Settings, SettingsLive } from '../../src/Settings.ts';

/** The layer the API's Worker is built on, in a Worker that only says what it found. */
export default class SettingsProbe extends Cloudflare.Worker<SettingsProbe>()(
  'SettingsProbe',
  { main: import.meta.url, compatibility: { flags: ['nodejs_compat'], date: '2026-08-31' } },
  Effect.gen(function* () {
    const settings = yield* Settings;
    return {
      fetch: Effect.succeed(
        HttpServerResponse.jsonUnsafe({
          apiUrl: settings.apiUrl.href,
          authSecret: Redacted.value(settings.authSecret),
          google: Option.isSome(settings.google),
          store: Option.isSome(settings.storeSecret),
        }),
      ),
    };
  }).pipe(Effect.provide(SettingsLive)),
) {}
