import { Schema } from 'effect';

/** The widths a list card or a meal header asks for; anything else would fill the disk. */
export const THUMBNAIL_WIDTHS = ['160', '480'];

export class PhotoStorageError extends Schema.TaggedError<
  PhotoStorageError,
  { readonly brand: unique symbol }
>()('PhotoStorageError', {
  operation: Schema.Literals(['save', 'read', 'remove']),
  cause: Schema.Unknown,
}) {}

export class PhotoMissing extends Schema.TaggedError<PhotoMissing, { readonly brand: unique symbol }>()(
  'PhotoMissing',
  {},
) {}
