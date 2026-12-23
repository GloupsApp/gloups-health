import * as Cloudflare from '@alchemy.run/cloudflare';
import { PhotoWidth } from '@gloups/contracts';
import { RuntimeContext } from 'alchemy';
import { Array as Arr, Context, Effect, Layer, Schema, Stream } from 'effect';
import { personPrefix, thumbnailKey, thumbnailKeys } from './photo-key.ts';
import { PhotosBucket } from './PhotosBucket.ts';

/** The most R2 deletes in one call. */
const DELETE_MAX = 1000;

const JPEG = { httpMetadata: { contentType: 'image/jpeg' } };

/** Images made no smaller copy: an error page, or nothing at all. */
class ResizeFailed extends Schema.TaggedError<ResizeFailed, { readonly brand: unique symbol }>()('ResizeFailed', {
  status: Schema.Finite,
}) {}

/** Bytes on their way to someone. */
export interface OpenPhoto {
  readonly body: Stream.Stream<Uint8Array, Cloudflare.R2.R2Error>;
  readonly size: number;
}

export interface PhotosParts {
  readonly bucket: Pick<Cloudflare.R2.ReadWriteBucketClient, 'put' | 'get' | 'head' | 'list' | 'delete'>;
  readonly images: Pick<Cloudflare.Images.ImagesClient, 'input'>;
}

/**
 * The photos of meals, by key. Storage that does not answer is a defect: no
 * caller has anything better to do than try again.
 */
export class Photos extends Context.Service<
  Photos,
  {
    /** Whatever was there before is replaced. */
    save(key: string, image: Uint8Array): Effect.Effect<void>;
    /** Null when there is no such photo. */
    read(key: string): Effect.Effect<Uint8Array | null>;
    /** The photo, or its smaller copy, made the first time it is asked for. Null when there is no such photo. */
    open(key: string, width: PhotoWidth | undefined): Effect.Effect<OpenPhoto | null>;
    /** Smaller copies go too. A photo already gone is the outcome wanted. */
    remove(keys: ReadonlyArray<string>): Effect.Effect<void>;
    /** Everything this person ever photographed. */
    removeAll(personId: string): Effect.Effect<void>;
  }
>()('@gloups/server/Photos/Photos') {
  static readonly layer = Layer.effect(
    Photos,
    Effect.gen(function* () {
      const bucket = yield* Cloudflare.R2.ReadWriteBucket(PhotosBucket);
      const images = yield* Cloudflare.Images.Images('IMAGES');
      return yield* photosIn({ bucket, images });
    }),
  );
}

export const photosIn = Effect.fnUntraced(function* ({ bucket, images }: PhotosParts) {
  // Bindings ask for the runtime in their types alone.
  const runtime = yield* Layer.build(RuntimeContext.phantom);

  const discard = (keys: ReadonlyArray<string>) =>
    Effect.forEach(Arr.chunksOf(keys, DELETE_MAX), (chunk) => bucket.delete(chunk), { concurrency: 1, discard: true });

  const resize = Effect.fn('Photos.resize')(function* (original: Cloudflare.R2.ObjectBody, width: PhotoWidth) {
    const input = yield* images.input(original.body);
    const output = yield* input
      .transform({ width: Number(width), fit: 'scale-down' })
      .output({ format: 'image/jpeg', quality: 80 });
    const response = yield* output.response;
    const copy = yield* Effect.map(Effect.promise(() => response.arrayBuffer()), (body) => new Uint8Array(body));
    // Kept, an error page or an empty body would be served as the photo for good.
    if (!response.ok || copy.byteLength === 0) return yield* ResizeFailed.make({ status: response.status });
    return copy;
  });

  /**
   * A photo can be replaced or removed while its smaller copy is being made. So
   * the copy is written first and the photo looked at again after, while `save`
   * and `remove` touch the photo first and its copies after. Whoever comes last
   * sees the other, and no copy outlives its photo.
   */
  const keep = Effect.fn('Photos.keep')(function* (
    original: Cloudflare.R2.ObjectBody,
    width: PhotoWidth,
    copy: Uint8Array,
  ) {
    const key = thumbnailKey({ of: original.key, width });
    yield* bucket.put(key, copy, JPEG);
    const unchanged = yield* bucket.head(original.key).pipe(
      Effect.map((now) => now !== null && now.etag === original.etag),
      Effect.orElseSucceed(() => false),
    );
    if (!unchanged) yield* bucket.delete(key);
  }, Effect.uninterruptible);

  const opened = (object: Cloudflare.R2.ObjectBody): OpenPhoto => ({ body: object.body, size: object.size });

  return Photos.of({
    save: Effect.fn('Photos.save')(function* (key, image) {
      yield* bucket.put(key, image, JPEG);
      yield* discard(thumbnailKeys(key));
    }, Effect.provideContext(runtime), Effect.orDie),

    read: Effect.fn('Photos.read')(function* (key) {
      const object = yield* bucket.get(key);
      return object === null ? null : yield* object.bytes();
    }, Effect.provideContext(runtime), Effect.orDie),

    open: Effect.fn('Photos.open')(function* (key, width) {
      const kept = yield* bucket.get(width === undefined ? key : thumbnailKey({ of: key, width }));
      if (kept !== null) return opened(kept);
      if (width === undefined) return null;

      const original = yield* bucket.get(key);
      if (original === null) return null;
      const copy = yield* resize(original, width);
      // Not kept, it is made again next time: no reason to refuse it now.
      yield* Effect.ignore(keep(original, width, copy));
      return { body: Stream.make(copy), size: copy.byteLength };
    }, Effect.provideContext(runtime), Effect.orDie),

    remove: Effect.fn('Photos.remove')(function* (keys) {
      yield* discard(keys);
      yield* discard(Arr.flatMap(keys, thumbnailKeys));
    }, Effect.provideContext(runtime), Effect.orDie),

    removeAll: Effect.fn('Photos.removeAll')(function* (personId) {
      // Read from the start each time, so that a photo arriving meanwhile goes too.
      while (true) {
        const { objects } = yield* bucket.list({ prefix: personPrefix(personId) });
        if (objects.length === 0) return;
        yield* discard(Arr.map(objects, (object) => object.key));
      }
    }, Effect.provideContext(runtime), Effect.orDie),
  });
});
