import { Schema } from 'effect';

export class ProductNotFound extends Schema.TaggedError<ProductNotFound, { readonly brand: unique symbol }>()(
  'ProductNotFound',
  {},
) {}
