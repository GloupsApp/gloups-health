import { describe, expect, it } from 'bun:test';
import type * as Cloudflare from '@alchemy.run/cloudflare';
import { Effect, Stream } from 'effect';
import { PhotoStorage } from '../../application/photo-storage';
import { PhotoMissing, PhotoStorageError } from '../../domain/photo';
import { r2PhotoStorageLayer } from './r2-photo-storage';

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
      json: () => Effect.succeed(JSON.parse(new TextDecoder().decode(bytes))),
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
        for (const key of Array.isArray(keys) ? keys : [keys]) store.delete(key);
      }),
    list: (options?: { prefix?: string }) =>
      Effect.sync(() => {
        const prefix = options?.prefix ?? '';
        const objects = [...store.keys()]
          .filter((key) => key.startsWith(prefix))
          .map((key) => ({ key }) as unknown as Cloudflare.R2.R2Object);
        return { objects, delimitedPrefixes: [], truncated: false as const };
      }),
  } as unknown as Cloudflare.R2.ReadWriteBucketClient;

  return { client, store };
}

function fakeImages(resized: Uint8Array<ArrayBuffer>) {
  let transforms = 0;
  const client = {
    input: () =>
      Effect.succeed({
        transform: () => ({
          output: () =>
            Effect.sync(() => {
              transforms += 1;
              return {
                response: Effect.succeed(new Response(resized)),
              };
            }),
        }),
      }),
  } as unknown as Cloudflare.Images.ImagesClient;
  return { client, transforms: () => transforms };
}

describe('r2 photo storage', () => {
  it('saves, reads, opens original, and caches resized thumbnails in R2', async () => {
    const bucket = fakeBucket();
    const resized = new Uint8Array([9, 8, 7]);
    const images = fakeImages(resized);
    const layer = r2PhotoStorageLayer(bucket.client, images.client);

    await Effect.runPromise(
      Effect.gen(function* () {
        const photos = yield* PhotoStorage;
        const key = yield* photos.save('user-1', new Uint8Array([1, 2, 3]));
        expect(key.startsWith('user-1/')).toBe(true);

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

  it('removes every photo owned by a deleted user', async () => {
    const bucket = fakeBucket();
    const images = fakeImages(new Uint8Array([1]));
    const layer = r2PhotoStorageLayer(bucket.client, images.client);

    await Effect.runPromise(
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

  it('distinguishes missing photos from R2 outages on open', async () => {
    const bucket = fakeBucket();
    const images = fakeImages(new Uint8Array([1]));
    const missing = await Effect.runPromise(
      Effect.flatMap(PhotoStorage, (photos) => Effect.flip(photos.open('user-1/nope.jpg'))).pipe(
        Effect.provide(r2PhotoStorageLayer(bucket.client, images.client)),
      ),
    );
    expect(missing).toBeInstanceOf(PhotoMissing);

    const brokenBucket = {
      ...bucket.client,
      get: () => Effect.fail(new PhotoStorageError({ operation: 'read', cause: 'r2_down' })),
    } as unknown as Cloudflare.R2.ReadWriteBucketClient;
    const outage = await Effect.runPromise(
      Effect.flatMap(PhotoStorage, (photos) => Effect.flip(photos.open('user-1/any.jpg'))).pipe(
        Effect.provide(r2PhotoStorageLayer(brokenBucket, images.client)),
      ),
    );
    expect(outage).toBeInstanceOf(PhotoStorageError);
  });
});
