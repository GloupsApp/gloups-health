import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { AdditiveFacts, BetterProduct, CatalogueEntry, Product, StoredProduct } from './rules/product.ts';

/** The countries a phone can hold the catalogue of. */
export const OfflineCountry = Schema.Literals(['fr', 'us']);
export type OfflineCountry = typeof OfflineCountry.Type;

/** The catalogue built for phones to hold, and what changed since the build before. */
export const OfflineManifest = Schema.Struct({
  /** Changes whenever a new catalogue is built; the phone compares it to its own. */
  version: Schema.String,
  products: Schema.Int,
  bytes: Schema.Int,
  /** The size once inflated, which is what a phone writes to disk. */
  plainBytes: Schema.optionalKey(Schema.Int),
  country: OfflineCountry,
  /** For a phone that holds the build named here. */
  delta: Schema.NullOr(Schema.Struct({ from: Schema.String, bytes: Schema.Int })),
});
export type OfflineManifest = typeof OfflineManifest.Type;

/** The outside source of products did not answer, so nobody can say what it holds. */
export class CatalogueUnavailable extends Domain.Rejection('CatalogueUnavailable', {}, { httpApiStatus: 503 }) {}

/**
 * Products, shared by everyone and tied to nobody. No call says who asks.
 *
 * The rules choose between what is kept, what the source says and what the
 * national catalogue holds, so each is asked for on its own.
 */
export const Catalogue = Domain.ExternalSystem(
  'Catalogue',
  {
    /** The copy kept from an earlier lookup, whatever its age. */
    product: { args: { barcode: Schema.String }, success: Schema.NullOr(StoredProduct) },
    /** What the outside source says now: null when it has no such product. */
    fetchProduct: {
      args: { barcode: Schema.String },
      success: Schema.NullOr(Product),
      error: CatalogueUnavailable,
    },
    /** Replaces the copy kept of this product. */
    saveProduct: { args: StoredProduct.fields },
    /** The product in the national catalogue. */
    entry: { args: { barcode: Schema.String }, success: Schema.NullOr(CatalogueEntry) },
    /** The entries of the national catalogue whose name holds the text, case and accents aside. */
    search: { args: { text: Schema.String }, success: Schema.Array(CatalogueEntry) },
    /** Better-rated products off the first of these shelves that has any. */
    alternatives: {
      args: { categories: Schema.Array(Schema.String), grade: Schema.String },
      success: Schema.Array(BetterProduct),
      error: CatalogueUnavailable,
    },
    /** What is known of these additives, and the codes nobody could be asked about. */
    additives: {
      args: { codes: Schema.Array(Schema.String) },
      success: { known: Schema.Array(AdditiveFacts), unread: Schema.Array(Schema.String) },
    },
    /** Null when no catalogue was built for that country. */
    manifest: { args: { country: OfflineCountry }, success: Schema.NullOr(OfflineManifest) },
  },
  { description: 'Food products, additives, and the catalogue a phone can hold.' },
);
