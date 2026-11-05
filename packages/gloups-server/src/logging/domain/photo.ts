import { Data, Schema } from 'effect';

/** The widths a list card or a meal header asks for; anything else would fill the disk. */
export const THUMBNAIL_WIDTHS = ['160', '480'];

export class PhotoStorageError extends Data.TaggedError('PhotoStorageError')<{
  readonly operation: 'save' | 'read' | 'remove';
  readonly cause: unknown;
}> {}

export class PhotoMissing extends Schema.TaggedError<PhotoMissing, { readonly brand: unique symbol }>()(
  'PhotoMissing',
  {},
) {}
