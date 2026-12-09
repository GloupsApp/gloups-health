import { Context, type Effect } from 'effect';
import type { BinarySource } from '../../shared/domain/binary';
import type { OfflineFileMissing } from '../domain/errors';
import type { OfflineCountry } from '../domain/offline-country';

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

/** The catalogues built for phones to hold, one per country, and where to read them from. */
export class OfflineCatalog extends Context.Service<
  OfflineCatalog,
  {
    readonly manifest: (country: OfflineCountry) => Effect.Effect<OfflineManifest, OfflineFileMissing>;
    readonly catalogPath: (country: OfflineCountry) => Effect.Effect<string, OfflineFileMissing>;
    readonly deltaPath: (country: OfflineCountry) => Effect.Effect<string, OfflineFileMissing>;
    readonly openCatalog: (country: OfflineCountry) => Effect.Effect<BinarySource, OfflineFileMissing>;
    readonly openDelta: (country: OfflineCountry) => Effect.Effect<BinarySource, OfflineFileMissing>;
  }
>()('gloups/catalog/OfflineCatalog') {}
