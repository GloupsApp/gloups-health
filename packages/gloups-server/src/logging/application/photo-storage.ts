import { Context, type Effect } from 'effect';
import type { BinarySource } from '../../shared/domain/binary';
import type { PhotoMissing, PhotoStorageError } from '../domain/photo';

/** Photos behind an opaque key, wherever they are kept. */
export class PhotoStorage extends Context.Service<
  PhotoStorage,
  {
    save(userId: string, image: Uint8Array, extension?: string): Effect.Effect<string, PhotoStorageError>;
    read(key: string): Effect.Effect<Uint8Array, PhotoStorageError>;
    /** A photo already gone is the outcome wanted. Its smaller copies go with it. */
    remove(key: string): Effect.Effect<void, PhotoStorageError>;
    /** Everything this person ever photographed. */
    removeAll(userId: string): Effect.Effect<void, PhotoStorageError>;
    /** Where the photo can be read from on local disk, at a thumbnail's width when one is asked for. */
    locate(key: string, width?: string): Effect.Effect<string, PhotoMissing>;
    /** Opens the photo (or a resized thumbnail) for an HTTP response, on disk or in object storage. */
    open(key: string, width?: string): Effect.Effect<BinarySource, PhotoMissing>;
  }
>()('gloups/logging/PhotoStorage') {}
