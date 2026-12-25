/**
 * Removes the photos no meal names: sent by the app for a meal that never came
 * to be. Reports first, and leaves alone what may still be waiting on a phone.
 *
 *   bun packages/gloups-server/scripts/purge-orphan-photos.ts --bucket <name> --named <file> [--apply]
 *
 * The file starts with when the meals were read (2026-01-31T12:00:00.000Z),
 * then holds every photo key a meal names, one a line.
 *
 * Reads CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, whose token needs
 * "Workers R2 Storage Read", and "Write" to apply.
 */
import { CredentialsFromEnv } from '@distilled.cloud/cloudflare/Credentials';
import { BunRuntime, BunServices } from '@effect/platform-bun';
import { RuntimeContext } from 'alchemy';
import { Effect } from 'effect';
import { Command } from 'effect/cli';
import { FetchHttpClient } from 'effect/http';
import { purgeCommand } from '../src/Photos/Purge.ts';

Command.run(purgeCommand, { version: '1.0.0' }).pipe(
  Effect.provide([CredentialsFromEnv, FetchHttpClient.layer, BunServices.layer, RuntimeContext.phantom]),
  BunRuntime.runMain,
);
