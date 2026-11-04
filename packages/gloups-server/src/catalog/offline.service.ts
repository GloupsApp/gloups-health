import { Effect } from 'effect';
import { z } from 'zod';
import { NotFoundException } from '../http/errors';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

const offlineManifestSchema = z.object({
  /** Changes whenever a new catalogue is built; the phone compares it to its own. */
  version: z.string(),
  products: z.number(),
  bytes: z.number(),
  /** The size once inflated, which is what a phone writes to disk. */
  plainBytes: z.number().optional(),
  country: z.string(),
  /** What changed since the build before, for a phone that holds that one. */
  delta: z.object({ from: z.string(), bytes: z.number() }).nullable().default(null),
});

export type OfflineManifest = z.infer<typeof offlineManifestSchema>;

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
        offlineManifestSchema.parse(
          JSON.parse(await readFile(resolve(this.directory, MANIFEST), { encoding: 'utf8', signal })),
        ),
      catch: () => new NotFoundException('catalog_not_built'),
    });
  }

  stream() {
    return this.open(FILE, 'catalog_not_built');
  }

  streamDelta() {
    return this.open(DELTA, 'delta_not_built');
  }

  private open(name: string, error: 'catalog_not_built' | 'delta_not_built') {
    const path = resolve(this.directory, name);
    return Effect.tryPromise({
      try: () => stat(path),
      catch: () => new NotFoundException(error),
    }).pipe(Effect.map(() => createReadStream(path)));
  }
}
