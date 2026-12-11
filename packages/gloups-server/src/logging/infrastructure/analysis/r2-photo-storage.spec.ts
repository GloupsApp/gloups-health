import { describe, expect, it } from 'bun:test';
import type * as Cloudflare from '@alchemy.run/cloudflare';
import { Array as Arr, Effect, Order, Schema, Stream, String as Str } from 'effect';
import { PhotoStorage } from '../../application/photo-storage';
import { PhotoMissing, PhotoStorageError } from '../../domain/photo';
import { r2PhotoStorageLayer } from './r2-photo-storage';

const parseJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

function fakeBucket() {
  const store = new Map<string, Uint8Array>();

  const makeBody = (key: string, bytes: Uint8Array): Cloudflare.R2.ObjectBody =>
    ({
      key,
      size: bytes.byteLength,
      body: Stream.make(bytes),
      bodyUsed: false,
      bytes: () => Effect.succeed(bytes),
      arrayBuffer: () => Effect.succeed(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)),
      text: () => Effect.succeed(new TextDecoder().decode(bytes)),
      json: () => parseJson(new TextDecoder().decode(bytes)),
      writeHttpMetadata: () => Effect.void,
    }) as unknown as Cloudflare.R2.ObjectBody;

  const client = {
    put: (key: string, value: Uint8Array) =>
      Effect.sync(() => {
        store.set(key, new Uint8Array(value));
        return { key, size: value.byteLength } as unknown as Cloudflare.R2.R2Object;
      }),
    get: (key: string) =>
      Effect.sync(() => {
        const bytes = store.get(key);
        return bytes === undefined ? null : makeBody(key, bytes);
      }),
    delete: (keys: string | string[]) =>
      Effect.sync(() => {
        for (const key of Arr.ensure(keys)) store.delete(key);
      }),
    // Two keys a page, so a listing longer than that has to follow its cursor.
    list: (options?: { prefix?: string; cursor?: string }) =>
      Effect.sync(() => {
        lists += 1;
        const prefix = options?.prefix ?? '';
        // Like R2's, the cursor names where the last page ended, not how far it went.
        const after = options?.cursor ?? '';
        const matching = Arr.sort(
          Arr.filter([...store.keys()], (key) => Str.startsWith(key, prefix) && key > after),
          Order.String,
        );
        const page = matching.slice(0, 2);
        const objects = Arr.map(page, (key) => ({ key }) as unknown as Cloudflare.R2.R2Object);
        return matching.length > 2
          ? { objects, delimitedPrefixes: [], truncated: true as const, cursor: page[1] }
          : { objects, delimitedPrefixes: [], truncated: false as const };
      }),
  } as unknown as Cloudflare.R2.ReadWriteBucketClient;
  let lists = 0;

  return { client, store, lists: () => lists };
}

function fakeImages(resized: Uint8Array<ArrayBuffer>, respond = () => new Response(resized)) {
  let transforms = 0;
  const client = {
    input: () =>
      Effect.succeed({
        transform: () => ({
          output: () =>
            Effect.sync(() => {
              transforms += 1;
              return {
                response: Effect.sync(respond),
              };
            }),
        }),
      }),
  } as unknown as Cloudflare.Images.ImagesClient;
  return { client, transforms: () => transforms };
}

describe('r2 photo storage', () => {
  it('saves, reads, opens original, and caches resized thumbnails in R2', () => {
    const bucket = fakeBucket();
    const resized = new Uint8Array([9, 8, 7]);
    const images = fakeImages(resized);
    const layer = r2PhotoStorageLayer(bucket.client, images.client);

    return Effect.runPromise(
      Effect.gen(function* () {
        const photos = yield* PhotoStorage;
        const key = yield* photos.save('user-1', new Uint8Array([1, 2, 3]));
        expect(Str.startsWith(key, 'user-1/')).toBe(true);

        const loaded = yield* photos.read(key);
        expect([...loaded]).toEqual([1, 2, 3]);

        const original = yield* photos.open(key);
        expect(original._tag).toBe('Stream');

        const firstThumb = yield* photos.open(key, '160');
        expect(firstThumb._tag).toBe('Bytes');
        if (firstThumb._tag === 'Bytes') expect([...firstThumb.bytes]).toEqual([9, 8, 7]);
        expect(images.transforms()).toBe(1);

        // Second request hits the R2 thumbnail cache without re-running Cloudflare Images.
        const cachedThumb = yield* photos.open(key, '160');
        expect(cachedThumb._tag).toBe('Stream');
        expect(images.transforms()).toBe(1);

        yield* photos.remove(key);
        expect(bucket.store.size).toBe(0);
      }).pipe(Effect.provide(layer)),
    );
  });

  it('removes every photo owned by a deleted user', () => {
    const bucket = fakeBucket();
    const images = fakeImages(new Uint8Array([1]));
    const layer = r2PhotoStorageLayer(bucket.client, images.client);

    return Effect.runPromise(
      Effect.gen(function* () {
        const photos = yield* PhotoStorage;
        yield* photos.save('user-1', new Uint8Array([1]));
        yield* photos.save('user-1', new Uint8Array([2]));
        const other = yield* photos.save('user-2', new Uint8Array([3]));

        yield* photos.removeAll('user-1');
        expect([...bucket.store.keys()]).toEqual([other]);
      }).pipe(Effect.provide(layer)),
    );
  });

  it('follows the listing past its first page when removing a user', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const bucket = fakeBucket();
        const images = fakeImages(new Uint8Array([1]));
        for (let index = 0; index < 5; index += 1) bucket.store.set(`user-1/${index}.jpg`, new Uint8Array([index]));
        bucket.store.set('user-2/kept.jpg', new Uint8Array([9]));

        yield* PhotoStorage.pipe(
          Effect.flatMap((photos) => photos.removeAll('user-1')),
          Effect.provide(r2PhotoStorageLayer(bucket.client, images.client)),
        );

        expect([...bucket.store.keys()]).toEqual(['user-2/kept.jpg']);
        expect(bucket.lists()).toBeGreaterThan(1);
      }),
    ));

  it('neither caches nor serves a thumbnail Images failed to make', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        for (const respond of [
          () => new Response('upstream error', { status: 502 }),
          () => new Response(new Uint8Array(0)),
        ]) {
          const bucket = fakeBucket();
          bucket.store.set('user-1/a.jpg', new Uint8Array([1, 2, 3]));
          const images = fakeImages(new Uint8Array([9]), respond);

          const failure = yield* PhotoStorage.pipe(
            Effect.flatMap((photos) => Effect.flip(photos.open('user-1/a.jpg', '160'))),
            Effect.provide(r2PhotoStorageLayer(bucket.client, images.client)),
          );

          expect(failure).toBeInstanceOf(PhotoStorageError);
          expect([...bucket.store.keys()]).toEqual(['user-1/a.jpg']);
        }
      }),
    ));

  it('distinguishes missing photos from R2 outages on open', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const bucket = fakeBucket();
        const images = fakeImages(new Uint8Array([1]));
        const missing = yield* PhotoStorage.pipe(
          Effect.flatMap((photos) => Effect.flip(photos.open('user-1/nope.jpg'))),
          Effect.provide(r2PhotoStorageLayer(bucket.client, images.client)),
        );
        expect(missing).toBeInstanceOf(PhotoMissing);

        const brokenBucket = {
          ...bucket.client,
          get: () => Effect.fail(PhotoStorageError.make({ operation: 'read', cause: 'r2_down' })),
        } as unknown as Cloudflare.R2.ReadWriteBucketClient;
        const outage = yield* PhotoStorage.pipe(
          Effect.flatMap((photos) => Effect.flip(photos.open('user-1/any.jpg'))),
          Effect.provide(r2PhotoStorageLayer(brokenBucket, images.client)),
        );
        expect(outage).toBeInstanceOf(PhotoStorageError);
      }),
    ));
});
