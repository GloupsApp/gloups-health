import { parse, withDefault } from '@gloups/contracts';
import { Effect, Schema } from 'effect';
import { OfflineFileMissing } from '../domain/errors';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

const offlineManifestSchema = Schema.Struct({
  /** Changes whenever a new catalogue is built; the phone compares it to its own. */
  version: Schema.String,
  products: Schema.Finite,
  bytes: Schema.Finite,
  /** The size once inflated, which is what a phone writes to disk. */
  plainBytes: Schema.optionalKey(Schema.Finite),
  country: Schema.String,
  /** What changed since the build before, for a phone that holds that one. */
  delta: withDefault(Schema.NullOr(Schema.Struct({ from: Schema.String, bytes: Schema.Finite })), null),
});

export type OfflineManifest = typeof offlineManifestSchema.Type;

const FILE = 'catalog-fr.sqlite.gz';
const DELTA = 'catalog-fr.delta.json.gz';
const MANIFEST = 'catalog-fr.json';

/**
 * The French catalogue as one downloadable file, built by scripts/build-offline-catalog.
 * The phone opens it as a SQLite database and never asks the server again.
 */
export class OfflineCatalogService {
  constructor(private readonly directory: string) {}

  /** Written by the build alongside the file, so the two can never disagree. */
  manifest() {
    return Effect.tryPromise({
      try: async (signal) =>
        parse(offlineManifestSchema,
          JSON.parse(await readFile(resolve(this.directory, MANIFEST), { encoding: 'utf8', signal })),
        ),
      catch: () => new OfflineFileMissing({ file: 'catalog' }),
    });
  }

  catalogPath() {
    return this.existingPath(FILE, 'catalog');
  }

  deltaPath() {
    return this.existingPath(DELTA, 'delta');
  }

  private existingPath(name: string, file: 'catalog' | 'delta') {
    const path = resolve(this.directory, name);
    return Effect.tryPromise({
      try: () => stat(path),
      catch: () => new OfflineFileMissing({ file }),
    }).pipe(Effect.as(path));
  }
}
