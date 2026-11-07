import { Context, type Effect } from 'effect';
import type { ImageNotFound } from '../domain/errors';

/** Packaging shots, kept here after the first person asks for one. */
export class CatalogImages extends Context.Service<
  CatalogImages,
  {
    storedPath(barcode: string, full?: boolean): Effect.Effect<string, ImageNotFound>;
    /** The same shot as bytes, for a meal that wants to keep it as its own. */
    bytes(barcode: string): Effect.Effect<Uint8Array | null>;
    /** Pulls what a page of results will ask for, so the asking finds it there. */
    warm(barcodes: string[]): Effect.Effect<void>;
  }
>()('gloups/catalog/CatalogImages') {}
