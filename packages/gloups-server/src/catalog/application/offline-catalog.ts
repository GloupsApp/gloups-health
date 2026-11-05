import { Context, type Effect } from 'effect';
import type { OfflineFileMissing } from '../domain/errors';

export interface OfflineManifest {
  /** Changes whenever a new catalogue is built; the phone compares it to its own. */
  readonly version: string;
  readonly products: number;
  readonly bytes: number;
  /** The size once inflated, which is what a phone writes to disk. */
  readonly plainBytes?: number;
  readonly country: string;
  /** What changed since the build before, for a phone that holds that one. */
  readonly delta: { readonly from: string; readonly bytes: number } | null;
}

/** The catalogue built for phones to hold, and where to read it from. */
export class OfflineCatalog extends Context.Service<
  OfflineCatalog,
  {
    readonly manifest: Effect.Effect<OfflineManifest, OfflineFileMissing>;
    readonly catalogPath: Effect.Effect<string, OfflineFileMissing>;
    readonly deltaPath: Effect.Effect<string, OfflineFileMissing>;
  }
>()('gloups/catalog/OfflineCatalog') {}
