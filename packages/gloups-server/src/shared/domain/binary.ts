import type { Stream } from 'effect';

/** A binary payload ready to be streamed in an HTTP response, whether from local disk or object storage. */
export type BinarySource =
  | { readonly _tag: 'File'; readonly path: string }
  | { readonly _tag: 'Bytes'; readonly bytes: Uint8Array }
  | {
      readonly _tag: 'Stream';
      readonly stream: Stream.Stream<Uint8Array, unknown>;
      readonly contentLength?: number;
    };
