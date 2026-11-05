import { Schema } from 'effect';

export class ProductNotFound extends Schema.TaggedError<ProductNotFound, { readonly brand: unique symbol }>()(
  'ProductNotFound',
  {},
) {}

/** The offline catalogue, or its delta, has not been built on this server. */
export class OfflineFileMissing extends Schema.TaggedError<
  OfflineFileMissing,
  { readonly brand: unique symbol }
>()('OfflineFileMissing', { file: Schema.Literals(['catalog', 'delta']) }) {}

export class ImageNotFound extends Schema.TaggedError<ImageNotFound, { readonly brand: unique symbol }>()(
  'ImageNotFound',
  {},
) {}
