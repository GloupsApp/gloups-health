import type * as Cloudflare from '@alchemy.run/cloudflare';
import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, Record as Rec, Stream, String as Str } from 'effect';
import { type PhotosParts, photosIn } from './Photos.ts';

const PHOTO = 'sam/meal-1/0.jpg';
const COPY = `${PHOTO}.w160.jpg`;

/** Just what the photos ask of a bucket. Workerd's own is used in `test/worker/photos.test.ts`. */
function bucketOf(start: Record<string, string>) {
  const kept = new Map(Rec.toEntries(start));
  const object = (key: string) => {
    const text = kept.get(key);
    if (text === undefined) return null;
    const bytes = new TextEncoder().encode(text);
    return { key, etag: text, size: bytes.byteLength, body: Stream.make(bytes) } as unknown as Cloudflare.R2.ObjectBody;
  };
  const bucket = {
    get: (key: string) => Effect.sync(() => object(key)),
    head: (key: string) => Effect.sync(() => object(key)),
    put: (key: string, value: Uint8Array) => Effect.sync(() => kept.set(key, new TextDecoder().decode(value))),
    delete: (keys: string | string[]) => Effect.sync(() => Arr.forEach(Arr.ensure(keys), (key) => kept.delete(key))),
    list: () => Effect.die('not listed here'),
  } as unknown as PhotosParts['bucket'];
  return { bucket, kept };
}

/** Images that answers whatever it is told to. */
function imagesOf(answer: () => Response) {
  const asked: unknown[] = [];
  const images = {
    input: () =>
      Effect.succeed({
        transform: (options: unknown) => {
          asked.push(options);
          return { output: () => Effect.succeed({ response: Effect.sync(answer) }) };
        },
      }),
  } as unknown as PhotosParts['images'];
  return { images, asked };
}

const textOf = Effect.fnUntraced(function* (parts: PhotosParts) {
  const photos = yield* photosIn(parts);
  const photo = yield* photos.open(PHOTO, '160');
  return photo === null ? null : yield* photo.body.pipe(Stream.decodeText, Stream.mkString);
}, Effect.scoped);

describe('a smaller copy', () => {
  it('is made once, and never larger than its photo', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { bucket, kept } = bucketOf({ [PHOTO]: 'photo' });
        const { images, asked } = imagesOf(() => new Response('small'));
        const made = yield* textOf({ bucket, images });
        const again = yield* textOf({ bucket, images });
        expect([made, again]).toEqual(['small', 'small']);
        expect(asked).toEqual([{ width: 160, fit: 'scale-down' }]);
        expect(kept.get(COPY)).toBe('small');
      }),
    ));

  it('is neither served nor kept when Images answers an error or nothing', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        for (const answer of [() => new Response('upstream error', { status: 502 }), () => new Response(null)]) {
          const { bucket, kept } = bucketOf({ [PHOTO]: 'photo' });
          const exit = yield* Effect.exit(textOf({ bucket, images: imagesOf(answer).images }));
          expect(exit._tag).toBe('Failure');
          expect([...kept.keys()]).toEqual([PHOTO]);
        }
      }),
    ));

  it('does not outlive a photo removed while it was being made', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { bucket, kept } = bucketOf({ [PHOTO]: 'photo' });
        const { images } = imagesOf(() => {
          kept.clear();
          return new Response('small');
        });
        yield* textOf({ bucket, images });
        expect([...kept.keys()]).toEqual([]);
      }),
    ));

  it('of a photo replaced meanwhile is not kept as the new one', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { bucket, kept } = bucketOf({ [PHOTO]: 'photo' });
        const { images } = imagesOf(() => {
          kept.set(PHOTO, 'another photo');
          return new Response('small');
        });
        yield* textOf({ bucket, images });
        expect([...kept.keys()]).toEqual([PHOTO]);
      }),
    ));

  it('is served even when it cannot be kept', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { bucket } = bucketOf({ [PHOTO]: 'photo' });
        const full = { ...bucket, put: () => Effect.fail('the bucket refuses') } as unknown as PhotosParts['bucket'];
        const { images } = imagesOf(() => new Response('small'));
        const text = yield* textOf({ bucket: full, images });
        expect(text).toBe('small');
      }),
    ));
});

describe('removing a photo', () => {
  it('takes the photo first, then its copies', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { bucket } = bucketOf({});
        const deleted: unknown[] = [];
        const watched = {
          ...bucket,
          delete: (keys: string[]) => Effect.sync(() => deleted.push(keys)),
        } as unknown as PhotosParts['bucket'];
        const photos = yield* photosIn({ bucket: watched, images: imagesOf(() => new Response('small')).images });
        yield* photos.remove([PHOTO]);
        expect(deleted).toEqual([[PHOTO], Arr.map(['160', '480'], (width) => Str.concat(PHOTO, `.w${width}.jpg`))]);
      }).pipe(Effect.scoped),
    ));
});
